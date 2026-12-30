/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — L1–L6 (42%) Edited Configuration Verification Suite
 *
 * Tests strictly:
 *  1. Confirmed 6-level structure: L1 5%, L2 10%, L3 8%, L4 7%, L5 6%, L6 6% = 42%
 *  2. Calculation base = ORIGINAL PACKAGE AMOUNT (never ₹36,980 pool)
 *  3. L7, L8+ removed & rejected from active calculation
 *  4. Retained rank structure is REVIEW ONLY (never auto-added to L1–L6 / no double-pay)
 *  5. Package C (₹1,01,000) reconciliation -> SHORTAGE −₹20,590.00
 *  6. Package B (₹25,000) reconciliation -> EXCESS +₹1,250.00
 *  7. Package F (₹7,000 legacy) -> ₹0 commission eligibility
 *  8. Inactive S. Senior -> Company Pool (separate from Company Reserve; no upline transfer)
 *  9. Rolling 3-month BV drops oldest month when new month enters
 * 10. Configuration MUST NOT be marked Owner Approved (ownerApproved === false, PENDING_OWNER_APPROVAL)
 * 11. Full 6-level batch execution with exact paise reconciliation (Δ = ₹0.00)
 */

import assert from 'node:assert/strict';
import {
  APPROVED_LEVEL_RATES_BPS,
  APPROVED_TOTAL_LEVEL_RATE_BPS,
  CONFIGURATION_APPROVAL_STATUS,
  MAX_COMMISSION_LEVEL,
  OWNER_APPROVED,
  RANK_QUALIFICATION_RULES,
  REVIEW_ONLY_RANK_BENEFITS,
  calculateAuthoritativeIncomeSheet,
  calculateAuthoritativePackageSplit,
  calculateSeniorOverrides,
  evaluateAuthoritativeRank,
  formatInrFromPaise,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import {
  DEFAULT_EDITED_L1_L6_CONFIG,
  DEFAULT_LOCKED_CALCULATION_CONFIG,
  buildIndividualMemberStatement,
  createPrePgTestSimulationFixture,
  executeAuthoritativeCalculationBatch,
  validateMlmCalculationConfig,
  type CalculationRuleConfig,
} from '../src/utils/elevaCalculationPipeline.ts';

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
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log('\n=== ELEVA L1–L6 (42%) Edited Configuration Test Suite ===\n');

// 1. Approval lock
test('OWNER_APPROVED is strictly false and status is PENDING_OWNER_APPROVAL', () => {
  assert.equal(OWNER_APPROVED, false);
  assert.equal(CONFIGURATION_APPROVAL_STATUS, 'PENDING_OWNER_APPROVAL');
  assert.equal(DEFAULT_LOCKED_CALCULATION_CONFIG.ownerApproved, false);
  assert.equal(DEFAULT_EDITED_L1_L6_CONFIG.ownerApproved, false);
  const v = validateMlmCalculationConfig(DEFAULT_EDITED_L1_L6_CONFIG);
  assert.equal(v.readyForLivePayout, false);
  assert.equal(v.status, 'PENDING_LOCKED');
  assert.ok(v.missingConfigs.some((m) => m.key === 'OWNER_APPROVAL_PENDING'));
});

// 2. Confirmed 6 levels = 42%
test('Exact 6-level structure: L1 5%, L2 10%, L3 8%, L4 7%, L5 6%, L6 6% = 42%', () => {
  assert.equal(MAX_COMMISSION_LEVEL, 6);
  assert.equal(APPROVED_LEVEL_RATES_BPS.length, 6);
  const expected = [
    { level: 1, rateBps: 500 },
    { level: 2, rateBps: 1000 },
    { level: 3, rateBps: 800 },
    { level: 4, rateBps: 700 },
    { level: 5, rateBps: 600 },
    { level: 6, rateBps: 600 },
  ];
  for (let i = 0; i < 6; i++) {
    assert.equal(APPROVED_LEVEL_RATES_BPS[i].level, expected[i].level);
    assert.equal(APPROVED_LEVEL_RATES_BPS[i].rateBps, expected[i].rateBps);
  }
  const sum = APPROVED_LEVEL_RATES_BPS.reduce((s, r) => s + r.rateBps, 0);
  assert.equal(sum, 4200);
  assert.equal(APPROVED_TOTAL_LEVEL_RATE_BPS, 4200);
});

// 3. Package C exact calculation & SHORTAGE −₹20,590.00
test('Package C (₹1,01,000): L1–L6 on original package = ₹42,420; SHORTAGE = −₹20,590.00', () => {
  const c = calculateAuthoritativePackageSplit({ packageCode: 'C' });
  assert.equal(c.basePricePaise, 10100000);
  assert.equal(c.rapidMoneyPaise, 2086000);
  assert.equal(c.productAllocationPaise, 4040000);
  assert.equal(c.directUplinePaise, 1791000);
  assert.deepEqual(
    c.levelBreakdownPaise.map((l) => l.amountPaise),
    [505000, 1010000, 808000, 707000, 606000, 606000]
  );
  assert.ok(c.levelBreakdownPaise.every((l) => l.originalPackageAmountPaise === 10100000));
  assert.equal(c.levelPoolL1ToL6Paise, 4242000);
  assert.equal(c.totalBeforeWholeTeamBonusPaise, 12159000);
  assert.equal(c.allocationStatus, 'SHORTAGE');
  assert.equal(c.fundingStatus, 'SHORTFALL');
  assert.equal(c.shortagePaise, 2059000);
  assert.equal(c.fundingDeltaPaise, -2059000);
  assert.equal(c.wholeTeamBonusContributionPaise, 0);
  assert.equal(c.ownerApproved, false);
  assert.equal(c.configurationApprovalStatus, 'PENDING_OWNER_APPROVAL');
});

// 4. Package B exact calculation & EXCESS +₹1,250.00
test('Package B (₹25,000): L1–L6 on original package = ₹10,500; EXCESS = +₹1,250.00', () => {
  const b = calculateAuthoritativePackageSplit({ packageCode: 'B' });
  assert.equal(b.basePricePaise, 2500000);
  assert.equal(b.rapidMoneyPaise, 700000);
  assert.equal(b.productAllocationPaise, 625000);
  assert.equal(b.directUplinePaise, 0);
  assert.deepEqual(
    b.levelBreakdownPaise.map((l) => l.amountPaise),
    [125000, 250000, 200000, 175000, 150000, 150000]
  );
  assert.ok(b.levelBreakdownPaise.every((l) => l.originalPackageAmountPaise === 2500000));
  assert.equal(b.levelPoolL1ToL6Paise, 1050000);
  assert.equal(b.totalBeforeWholeTeamBonusPaise, 2375000);
  assert.equal(b.allocationStatus, 'EXCESS');
  assert.equal(b.fundingStatus, 'FUNDED');
  assert.equal(b.excessPaise, 125000);
  assert.equal(b.fundingDeltaPaise, 125000);
  assert.equal(b.ownerApproved, false);
});

// 5. Package F ineligible
test('Package F (₹7,000 legacy): ₹0 commission across all 6 levels', () => {
  const f = calculateAuthoritativePackageSplit({ packageCode: 'F' });
  assert.equal(f.commissionEligible, false);
  assert.equal(f.levelPoolL1ToL6Paise, 0);
  assert.ok(f.levelBreakdownPaise.every((l) => l.amountPaise === 0 && !l.eligible));
});

// 6. L7 and L8 excluded from active income sheet AND blocked in config validator
test('L7 & L8 are excluded from calculateAuthoritativeIncomeSheet and rejected in validator', () => {
  const sheet = calculateAuthoritativeIncomeSheet({
    accountId: 'test-l7-check',
    monthKey: '2026-12',
    packageCode: 'C',
    rankCode: 'COUNT',
    directPartnerBvPaise: 0,
    levelBvPaise: [
      { level: 1, bvPaise: 10100000, rateBps: 500 },
      { level: 6, bvPaise: 10100000, rateBps: 600 },
      { level: 7, bvPaise: 10100000, rateBps: 500 },
      { level: 8, bvPaise: 10100000, rateBps: 500 },
    ],
    gpgPersonalPaidPaise: 200100,
    gpgTeamPaidPaise: 0,
    activeGpgType: 'personal',
    tdsRateBps: 0,
    uplineSeniors: [],
  });
  // Only L1 (₹5,050) + L6 (₹6,060) = ₹11,110; L7 and L8 ignored!
  assert.equal(sheet.grossGeneratedIncomePaise, 505000 + 606000);
  assert.ok(sheet.levelBreakdown.every((r) => r.level >= 1 && r.level <= 6));

  const badCfg: CalculationRuleConfig = {
    ...DEFAULT_EDITED_L1_L6_CONFIG,
    ownerApproved: true,
    levelRatesApproved: true,
    tdsRateBps: 1000,
    tdsApproved: true,
    levelRatesBps: [
      ...APPROVED_LEVEL_RATES_BPS.map(({ level, rateBps }) => ({ level, rateBps })),
      { level: 7, rateBps: 200 },
    ],
  };
  const v = validateMlmCalculationConfig(badCfg);
  assert.equal(v.readyForLivePayout, false);
  assert.equal(v.status, 'PENDING_LOCKED');
});

// 7. Review-only rank benefits never auto-added to L1–L6
test('All 8 retained rank benefits are REVIEW ONLY and NOT auto-added to L1–L6', () => {
  assert.equal(REVIEW_ONLY_RANK_BENEFITS.length, 8);
  assert.ok(REVIEW_ONLY_RANK_BENEFITS.every((r) => r.activeInCalculation === false));
  assert.ok(REVIEW_ONLY_RANK_BENEFITS.every((r) => r.autoAddedToL1ToL6 === false));
  assert.equal(RANK_QUALIFICATION_RULES.sSeniorDirectDukesRequired, 4);
  assert.equal(RANK_QUALIFICATION_RULES.dukeRolling3MonthBvPaise, 1650000000);
  assert.equal(RANK_QUALIFICATION_RULES.dukeTeamBusinessBonusBps, 100);
  const sPreDuke = REVIEW_ONLY_RANK_BENEFITS.find((r) => r.key === 's_pre_duke');
  assert.ok(sPreDuke && sPreDuke.approximate === true && sPreDuke.displayRate === '~2%');
});

// 8. Inactive S. Senior routes strictly to Company Pool (NO upline transfer, separate from Company Reserve)
test('Inactive S. Senior routes 2% to Company Pool (separate from Reserve, no upline transfer)', () => {
  const sr = calculateSeniorOverrides({
    originalLowerRankIncomePaise: 1000000, // ₹10,000
    uplineSeniors: [
      { accountId: 'sr-active', isSeniorS: true, isActive: true, isPresent: true },
      { accountId: 'sr-inactive', isSeniorS: true, isActive: false, isPresent: true },
      { accountId: 'sr-absent', isSeniorS: true, isActive: true, isPresent: false },
    ],
  });
  assert.equal(sr.eligibleSeniorCount, 1);
  assert.equal(sr.inactiveToPoolCount, 1);
  assert.equal(sr.totalOverridePaise, 20000); // ₹200 to active senior ONLY
  assert.equal(sr.companyPoolPaise, 20000); // ₹200 to Company Pool (NOT transferred to active senior!)
  assert.equal(sr.lines.find((l) => l.seniorAccountId === 'sr-inactive')?.routedTo, 'company_pool');
  assert.equal(sr.lines.find((l) => l.seniorAccountId === 'sr-absent')?.routedTo, 'excluded_absent');
});

// 9. Rolling 3-month BV drops oldest month when new month enters
test('Rolling 3-month BV strictly excludes month older than 3-month window', () => {
  const evalResult = evaluateAuthoritativeRank({
    accountId: 'r-test',
    currentCategory: 'C',
    previousRank: 'DUKE',
    directPartners: [],
    targetMonthKey: '2026-12',
    teamBvByMonthPaise: [
      { monthKey: '2026-09', eligibleMixedBvPaise: 500000000 }, // Oldest (drops off!)
      { monthKey: '2026-10', eligibleMixedBvPaise: 100000000 },
      { monthKey: '2026-11', eligibleMixedBvPaise: 200000000 },
      { monthKey: '2026-12', eligibleMixedBvPaise: 300000000 },
    ],
  });
  assert.equal(evalResult.rolling3MonthTeamBvPaise, 600000000); // 10+20+30 Cr only (Sep excluded)
});

// 10. Full 6-level batch simulation reconciles to Δ = ₹0.00 with separate Company Pool & Company Reserve
test('6-level simulation batch exercises L1–L6 (42%), Company Pool & Reserve with Δ = ₹0.00', () => {
  const fx = createPrePgTestSimulationFixture();
  const simConfig: CalculationRuleConfig = {
    ...DEFAULT_EDITED_L1_L6_CONFIG,
    ownerApproved: true, // TEST-ONLY simulation execution
    levelRatesApproved: true,
    tdsRateBps: 1000,
    tdsApproved: true,
  };
  const batch = executeAuthoritativeCalculationBatch({
    monthKey: fx.monthKey,
    members: fx.members,
    bvLedger: fx.bvLedger,
    renewals: fx.renewals,
    config: simConfig,
    actorId: 'test-runner',
  });
  assert.equal(batch.reconciliation.isReconciled, true);
  assert.equal(batch.reconciliation.unexplainedDifferencePaise, 0);
  // Total generated from ₹1,01,000 across all 6 levels = 42% = ₹42,420
  assert.equal(batch.reconciliation.totalGeneratedIncomePaise, 4242000);
  // L1 (₹5,050 non-GPG) + L5 (₹6,060 inactive/non-GPG) -> Company Reserve = ₹11,110
  assert.equal(batch.reconciliation.companyReservePaise, 505000 + 606000);
  // Company Pool is positive (>0) because L5 is an inactive S. Senior above L2/L3/L4!
  assert.ok(batch.reconciliation.companyPoolPaise > 0);
  // Separate Pool and Reserve account balance check
  const accounted =
    batch.reconciliation.memberAllocationsNetPaise +
    batch.reconciliation.seniorOverridesPaise +
    batch.reconciliation.companyPoolPaise +
    batch.reconciliation.companyReservePaise +
    batch.reconciliation.tdsDeductionsPaise;
  assert.equal(accounted, batch.reconciliation.totalGeneratedIncomePaise);

  // Verify L2 statement reconciles individually and exposes monthly vs rolling 3m BV
  const l2Member = fx.members.find((m) => m.accountId === 'test-l2-m')!;
  const l2Stmt = buildIndividualMemberStatement({ batch, member: l2Member, allMembers: fx.members });
  assert.ok(l2Stmt && l2Stmt.reconciled);
  assert.ok(l2Stmt.companyPoolDeductedPaise > 0);
  console.log(
    `        [SIM] TotalGen=${formatInrFromPaise(batch.reconciliation.totalGeneratedIncomePaise)} | ` +
      `Net=${formatInrFromPaise(batch.reconciliation.memberAllocationsNetPaise)} | ` +
      `Senior=${formatInrFromPaise(batch.reconciliation.seniorOverridesPaise)} | ` +
      `Pool=${formatInrFromPaise(batch.reconciliation.companyPoolPaise)} | ` +
      `Reserve=${formatInrFromPaise(batch.reconciliation.companyReservePaise)} | ` +
      `TDS=${formatInrFromPaise(batch.reconciliation.tdsDeductionsPaise)} | Δ=₹0.00`
  );
});

// 11. Blocked default config produces 0 payable income (never silently approves!)
test('DEFAULT_EDITED_L1_L6_CONFIG blocks live batch payout (status=BLOCKED_MISSING_CONFIG)', () => {
  const fx = createPrePgTestSimulationFixture();
  const blocked = executeAuthoritativeCalculationBatch({
    monthKey: fx.monthKey,
    members: fx.members,
    bvLedger: fx.bvLedger,
    renewals: fx.renewals,
    config: DEFAULT_EDITED_L1_L6_CONFIG,
    actorId: 'test-runner',
  });
  assert.equal(blocked.status, 'BLOCKED_MISSING_CONFIG');
  assert.equal(blocked.ownerApproved, false);
  assert.equal(blocked.configurationApprovalStatus, 'PENDING_OWNER_APPROVAL');
  assert.ok(blocked.memberSnapshots.every((s) => s.pendingIncomePaise === 0 && s.netPayablePaise === 0));
});

console.log(`\nResult: ${passed} passed, ${failed} failed (total ${passed + failed})\n`);
if (failed > 0) process.exit(1);
