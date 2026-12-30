/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ELEVA TEXTILE PVT LTD — Master Automated Verification Suite
 *
 * Exercises the pure integer-paise compensation, package split, GPG,
 * Premium/T upgrade, Matrix absent/GPG-ineligible reallocation,
 * refund reversal, Matrix integrity checker, 28-field income profile,
 * and BusinessRuleConfig defaults (Binary frozen).
 *
 * Run with: npx tsx scripts/testElevaMasterSystem.ts
 */

import assert from 'node:assert/strict';
import {
  applyBps,
  buildCustomerIncomeProfile,
  buildRefundReversalPlan,
  calculatePackagePurchaseSplit,
  calculatePremiumBvCommission,
  checkMatrixTreeIntegrity,
  CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
  CONFIRMED_TEAM_GPG_TARGET_PAISE,
  DEFAULT_GPG_POLICY,
  evaluateMonthlyGpg,
  evaluatePremiumQualification,
  fromPaise,
  PREMIUM_STARTING_BV_RATE_BPS,
  resolveMatrixLevelAllocations,
  toPaise,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import {
  createDefaultBusinessRuleConfig,
  validatePackageSplit,
} from '../src/utils/businessEngine.ts';
import type { WholesaleCustomer } from '../src/db/indexedDb.ts';
import type {
  AccountingCommissionRecord,
  CustomerCategory,
  MatrixPlacementNode,
  MatrixTreeConfig,
  PackageAllocationRecord,
} from '../src/types/index.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${(err as Error).message}`);
  }
}

function makeCustomer(
  id: string,
  overrides: Partial<WholesaleCustomer> = {}
): WholesaleCustomer {
  const category: CustomerCategory = overrides.category ?? 'C';
  return {
    id,
    serialNumber: overrides.serialNumber ?? `ELV-${id.toUpperCase()}`,
    name: overrides.name ?? `Member ${id}`,
    phone: overrides.phone ?? '9800000000',
    email: overrides.email ?? `${id}@example.com`,
    city: 'Mumbai',
    address: 'Test Address',
    category,
    initialPackageCategory: overrides.initialPackageCategory ?? category,
    status: overrides.status ?? 'active',
    approvalStatus: overrides.approvalStatus ?? 'approved',
    isArchived: overrides.isArchived ?? false,
    sponsorCustomerId: overrides.sponsorCustomerId ?? null,
    totalOrders: 0,
    totalSpent: 0,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  } as WholesaleCustomer;
}

function makeAllocation(
  id: string,
  customerId: string,
  packageType: CustomerCategory,
  basePriceBeforeGst: number,
  createdAt = '2026-12-05T10:00:00.000Z'
): PackageAllocationRecord {
  return {
    id,
    allocationNumber: `PKG-2026-${id}`,
    sourceKey: `manual:${id}`,
    sourceType: 'direct_c_package',
    customerId,
    customerSerial: `ELV-${customerId.toUpperCase()}`,
    customerName: `Member ${customerId}`,
    packageType,
    basePriceBeforeGst,
    gstPercent: 12,
    gstAmount: basePriceBeforeGst * 0.12,
    grossTotalWithGst: basePriceBeforeGst * 1.12,
    stockCostAllocation: basePriceBeforeGst * 0.4,
    commissionPoolAllocation: 0,
    companyProfitAllocation: 0,
    unallocatedReserveAllocation: 0,
    rapidMoneyIssued: false,
    matrixDistributed: false,
    createdAt,
    createdBy: 'test-runner',
  };
}

function makePlacement(
  customerId: string,
  parentCustomerId: string | null,
  depth: number,
  positionIndex: number,
  overrides: Partial<MatrixPlacementNode> = {}
): MatrixPlacementNode {
  return {
    id: `node_${customerId}`,
    treeId: overrides.treeId ?? 'main',
    customerId,
    customerSerial: overrides.customerSerial ?? `ELV-${customerId.toUpperCase()}`,
    customerName: overrides.customerName ?? `Member ${customerId}`,
    customerCategory: overrides.customerCategory ?? 'C',
    positionNumber: overrides.positionNumber ?? depth * 10 + positionIndex,
    positionIndex,
    parentCustomerId,
    parentSerial: parentCustomerId ? `ELV-${parentCustomerId.toUpperCase()}` : undefined,
    parentName: parentCustomerId ? `Member ${parentCustomerId}` : undefined,
    sponsorCustomerId: overrides.sponsorCustomerId ?? null,
    depth,
    branchPath: overrides.branchPath ?? `/${customerId}`,
    childCustomerIds: overrides.childCustomerIds ?? [],
    isEligible: overrides.isEligible ?? true,
    placedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTree(overrides: Partial<MatrixTreeConfig> = {}): MatrixTreeConfig {
  return {
    id: 'main',
    treeName: 'Main Matrix',
    treeType: 'matrix',
    positionsPerParent: 3,
    maxDepth: 5,
    status: 'active',
    eligibleCategories: ['B', 'C'],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  } as MatrixTreeConfig;
}

function makeCommission(
  id: string,
  recipientCustomerId: string,
  grossAmount: number,
  govDeductionAmount: number,
  settledAmount: number,
  overrides: Partial<AccountingCommissionRecord> = {}
): AccountingCommissionRecord {
  const netPayableAmount = grossAmount - govDeductionAmount;
  return {
    id,
    idempotencyKey: overrides.idempotencyKey ?? `idem_${id}`,
    commissionType: overrides.commissionType ?? 'matrix',
    commissionSourceTag: overrides.commissionSourceTag ?? 'matrix',
    packageAllocationId: overrides.packageAllocationId ?? 'alloc_1',
    allocationNumber: overrides.allocationNumber ?? 'PKG-2026-0001',
    sourceCustomerId: overrides.sourceCustomerId ?? 'src1',
    sourceCustomerSerial: 'ELV-SRC1',
    sourceCustomerName: 'Source One',
    recipientCustomerId,
    recipientCustomerSerial: `ELV-${recipientCustomerId.toUpperCase()}`,
    recipientCustomerName: `Member ${recipientCustomerId}`,
    matrixLevel: overrides.matrixLevel ?? 1,
    grossAmount,
    govDeductionPercent: govDeductionAmount > 0 ? 10 : 0,
    govDeductionAmount,
    netPayableAmount,
    isGovDeductionExempt: govDeductionAmount === 0,
    settlementStatus: settledAmount >= netPayableAmount ? 'settled' : settledAmount > 0 ? 'partially_settled' : 'pending',
    settledAmount,
    createdAt: overrides.createdAt ?? '2026-12-10T10:00:00.000Z',
    createdBy: overrides.createdBy ?? 'test-runner',
    ...overrides,
  };
}

console.log('\nELEVA TEXTILE PVT LTD — Master Compensation & Integrity Test Suite\n');

// 1. Exact integer-paise arithmetic
test('toPaise / fromPaise / applyBps have zero floating-point drift', () => {
  assert.equal(toPaise(101000), 10100000);
  assert.equal(toPaise(0.1) + toPaise(0.2), 30);
  assert.equal(fromPaise(30), 0.3);
  assert.equal(applyBps(3500000, 4000), 1400000); // 40% of ₹35,000 = ₹14,000
  assert.equal(applyBps(10100000, 4000), 4040000); // 40% of ₹1,01,000 = ₹40,400
  assert.equal(applyBps(700000, 4000), 280000); // 40% of ₹7,000 = ₹2,800
  assert.equal(applyBps(10000, 500), 500); // 5% of ₹100 = ₹5
  assert.equal(applyBps(1, 5000), 1); // Half-away-from-zero rounding: 0.5 -> 1
  assert.equal(applyBps(-1, 5000), -1);
});

// 2. Package B split (approved authoritative values)
test('Package B split: ₹35,000 BV, ₹8,750 product (25%), ₹7,211 rebate, ₹6,206.44 direct, −₹117.44 WTBV shortfall', () => {
  const res = calculatePackagePurchaseSplit({ packageCode: 'B' });
  assert.equal(res.basePricePaise, 3500000);
  assert.equal(res.productAllocationPaise, 875000);
  assert.equal(res.rapidMoneyPaise, 721100);
  assert.equal(res.rapidMoneyRecipient, 'PURCHASING_CUSTOMER');
  assert.equal(res.directUplinePaise, 620644);
  assert.equal(res.matrixPoolPaise, 1260000);
  assert.equal(res.unallocatedHoldPaise, 23256);
  assert.equal(res.fundingStatus, 'SHORTFALL');
  assert.equal(res.fundingDeltaPaise, -11744);
  assert.equal(res.totalAllocatedPaise, 3500000);
  assert.equal(res.isBalanced, true);
  assert.equal(res.grossInvoiceTotalPaise, res.basePricePaise + res.gstAmountPaise);
});

// 3. Package C split (approved authoritative values)
test('Package C split: ₹1,01,000 BV, ₹25,250 product (25%), ₹20,810 rebate, ₹17,910 direct, −₹340 WTBV shortfall', () => {
  const res = calculatePackagePurchaseSplit({ packageCode: 'C' });
  assert.equal(res.basePricePaise, 10100000);
  assert.equal(res.productAllocationPaise, 2525000);
  assert.equal(res.rapidMoneyPaise, 2081000);
  assert.equal(res.rapidMoneyRecipient, 'PURCHASING_CUSTOMER');
  assert.equal(res.directUplinePaise, 1791000);
  assert.equal(res.directUplineRecipient, 'SPONSOR');
  assert.equal(res.matrixPoolPaise, 3636000);
  assert.equal(res.unallocatedHoldPaise, 67000);
  assert.equal(res.fundingStatus, 'SHORTFALL');
  assert.equal(res.fundingDeltaPaise, -34000);
  assert.equal(res.totalAllocatedPaise, 10100000);
  assert.equal(res.isBalanced, true);
  assert.ok(res.warnings.some((w) => w.includes('SHORTFALL')));
});

// 4. Package F split (approved authoritative values)
test('Package F split: ₹7,000 BV, ₹0 product (0%), ₹0 rebate, ₹0 direct until upgrade', () => {
  const res = calculatePackagePurchaseSplit({ packageCode: 'F' });
  assert.equal(res.basePricePaise, 700000);
  assert.equal(res.productAllocationPaise, 0);
  assert.equal(res.rapidMoneyPaise, 0);
  assert.equal(res.directUplinePaise, 0);
  assert.equal(res.matrixPoolPaise, 0);
  assert.equal(res.unallocatedHoldPaise, 700000);
  assert.equal(res.totalAllocatedPaise, 700000);
  assert.equal(res.isBalanced, true);
  assert.ok(res.warnings.some((w) => w.toLowerCase().includes('upgraded')));
});

// 5. Over-allocation detection
test('Over-allocation sets isBalanced=false and emits warning', () => {
  const res = calculatePackagePurchaseSplit({
    packageCode: 'C',
    customCompanyProfitPaise: 3000000, // Exceeds remaining ₹21,830
  });
  assert.equal(res.isBalanced, false);
  assert.ok(res.unallocatedHoldPaise < 0);
  assert.ok(res.warnings.some((w) => w.includes('Over-allocation')));
});

// 6. BusinessRuleConfig defaults & Binary freeze
test('Default BusinessRuleConfig disables Binary and uses authoritative GPG targets ₹4,500 / ₹2,500', () => {
  const cfg = createDefaultBusinessRuleConfig();
  assert.equal(cfg.binary.enabled, false);
  assert.equal(cfg.gpg.teamGpgTargetInr, 4500);
  assert.equal(cfg.gpg.personalGpgTargetInr, 2500);
  assert.equal(cfg.gpg.bonusPercentOfCommissionPool, 0);
  assert.equal(cfg.gpg.rule5221Status, 'pending_confirmation');
  assert.equal(cfg.gpg.dubaiIncomeStatus, 'pending_confirmation');
  assert.equal(cfg.packages.C.directUplineAmount, 17910);
  assert.equal(cfg.packages.C.unallocatedReserveAllocation, 670);
  assert.equal(cfg.packages.F.commissionEligible, false);
  assert.equal(cfg.packages.B.commissionEligible, true);

  assert.equal(validatePackageSplit(cfg.packages.B).valid, true);
  assert.equal(validatePackageSplit(cfg.packages.C).valid, true);
  assert.equal(validatePackageSplit(cfg.packages.F).valid, true);

  const badSplit = { ...cfg.packages.C, unallocatedReserveAllocation: 0 };
  assert.equal(validatePackageSplit(badSplit).valid, false);
});

// 7. 5 pp inactive-GPG rule active; Dubai-side % and TDS remain PENDING_OWNER_APPROVAL
test('5 pp inactive-GPG rule is confirmed; Dubai-side % and TDS remain pending_confirmation', () => {
  assert.equal(DEFAULT_GPG_POLICY.levelAdjustment5221.status, 'confirmed');
  assert.equal(DEFAULT_GPG_POLICY.levelAdjustment5221.enabled, true);
  assert.equal(DEFAULT_GPG_POLICY.inactiveGpgDeductionBps, 500);
  assert.equal(DEFAULT_GPG_POLICY.dubaiSideIncome.status, 'pending_confirmation');
  assert.equal(DEFAULT_GPG_POLICY.dubaiSideIncome.enabled, false);
  assert.equal(DEFAULT_GPG_POLICY.dubaiSideIncome.rateBps, 0);
  assert.equal(DEFAULT_GPG_POLICY.tdsConfig.status, 'pending_confirmation');
});

// 8. Premium qualification: 4 valid direct C partners upgrades F -> Premium (preserves original F)
test('Premium qualification approves upgrade after 4 unique paid direct C partners via sponsorCustomerId', () => {
  const member = makeCustomer('f1', { category: 'F', initialPackageCategory: 'F' });
  const c1 = makeCustomer('c1', { category: 'C', sponsorCustomerId: 'f1' });
  const c2 = makeCustomer('c2', { category: 'C', sponsorCustomerId: 'f1' });
  const c3 = makeCustomer('c3', { category: 'C', sponsorCustomerId: 'f1' });
  const c4 = makeCustomer('c4', { category: 'C', sponsorCustomerId: 'f1' });

  const res = evaluatePremiumQualification({
    customer: member,
    allCustomers: [member, c1, c2, c3, c4],
    allocations: [
      makeAllocation('a1', 'c1', 'C', 101000),
      makeAllocation('a2', 'c2', 'C', 101000),
      makeAllocation('a3', 'c3', 'C', 101000),
      makeAllocation('a4', 'c4', 'C', 101000),
    ],
  });

  assert.equal(res.originalPackage, 'F');
  assert.equal(res.isPremium, true);
  assert.equal(res.isEligibleForUpgrade, true);
  assert.equal(res.verifiedDirectCCount, 4);
  assert.equal(res.startingBvRateBps, PREMIUM_STARTING_BV_RATE_BPS);
  assert.equal(res.idempotencyKey, 'premium_upgrade::f1');
});

// 9. Premium qualification negative exclusions
test('Premium qualification excludes indirect, self, duplicate, inactive, unpaid, refunded, and B/F directs', () => {
  const member = makeCustomer('b1', { category: 'B', initialPackageCategory: 'B', sponsorCustomerId: 'b1' }); // self-referral
  const cValid = makeCustomer('c1', { category: 'C', sponsorCustomerId: 'b1' });
  const cIndirect = makeCustomer('c2', { category: 'C', sponsorCustomerId: 'c1' });
  const cInactive = makeCustomer('c3', { category: 'C', sponsorCustomerId: 'b1', status: 'inactive' });
  const cArchived = makeCustomer('c4', { category: 'C', sponsorCustomerId: 'b1', isArchived: true });
  const cUnpaid = makeCustomer('c5', { category: 'C', sponsorCustomerId: 'b1' });
  const cRefunded = makeCustomer('c6', { category: 'C', sponsorCustomerId: 'b1' });
  const directB = makeCustomer('db', { category: 'B', sponsorCustomerId: 'b1' });
  const directF = makeCustomer('df', { category: 'F', sponsorCustomerId: 'b1' });

  const res = evaluatePremiumQualification({
    customer: member,
    allCustomers: [member, cValid, cValid, cIndirect, cInactive, cArchived, cUnpaid, cRefunded, directB, directF],
    allocations: [
      makeAllocation('a1', 'c1', 'C', 101000),
      makeAllocation('a2', 'c2', 'C', 101000),
      makeAllocation('a3', 'c3', 'C', 101000),
      makeAllocation('a4', 'c4', 'C', 101000),
      makeAllocation('a6', 'c6', 'C', 101000),
    ],
    refundedAllocationIds: new Set(['a6']),
  });

  assert.equal(res.isPremium, false);
  assert.equal(res.verifiedDirectCCount, 1);
  assert.deepEqual(res.qualifyingPartnerIds, ['c1']);
  assert.ok(res.excludedReasons.some((e) => e.customerId === 'b1'));
  assert.ok(res.excludedReasons.some((e) => e.customerId === 'c3'));
  assert.ok(res.excludedReasons.some((e) => e.customerId === 'c5'));
  assert.ok(res.excludedReasons.some((e) => e.customerId === 'c6'));
  assert.ok(res.excludedReasons.some((e) => e.customerId === 'db'));
  assert.ok(res.excludedReasons.some((e) => e.customerId === 'df'));
});

// 10. Premium starting commission = 5% of BV (GPG does NOT add another 5%)
test('Premium commission is exactly 5% of BV; incomplete GPG blocks withdrawal while preserving calculation', () => {
  const qual = calculatePremiumBvCommission({
    eligibleBvPaise: 1000000, // ₹10,000 BV
    isPremium: true,
    isMonthlyGpgQualified: true,
    tdsRateBps: 0,
  });
  assert.equal(qual.rateBps, 500);
  assert.equal(qual.grossCommissionPaise, 50000); // ₹500.00 (5%, NOT 10%)
  assert.equal(qual.netCommissionPaise, 50000);
  assert.equal(qual.status, 'PENDING');

  const blocked = calculatePremiumBvCommission({
    eligibleBvPaise: 1000000,
    isPremium: true,
    isMonthlyGpgQualified: false,
    tdsRateBps: 0,
  });
  assert.equal(blocked.grossCommissionPaise, 50000); // Calculated & displayed
  assert.equal(blocked.status, 'BLOCKED');

  const notPrem = calculatePremiumBvCommission({
    eligibleBvPaise: 1000000,
    isPremium: false,
    isMonthlyGpgQualified: true,
  });
  assert.equal(notPrem.grossCommissionPaise, 0);
  assert.equal(notPrem.status, 'BLOCKED');
});

// 11. Monthly GPG OR-rule: Team >= ₹4,500 OR Personal >= ₹2,500, no carryover, dedup
test('Monthly GPG OR-rule evaluates Team vs Personal strictly per month with dedup and no carryover', () => {
  assert.equal(CONFIRMED_TEAM_GPG_TARGET_PAISE, 450000);
  assert.equal(CONFIRMED_PERSONAL_GPG_TARGET_PAISE, 250000);

  const directIds = new Set(['d1']);
  const teamIds = new Set(['d1', 't1']);

  // Team only (indirect ₹4,500)
  const teamOnly = evaluateMonthlyGpg({
    customerId: 'u1',
    monthKey: '2026-12',
    directPartnerIds: directIds,
    teamMemberIds: teamIds,
    transactions: [
      { id: 'tx1', customerId: 't1', customerSerial: 'T1', customerName: 'Team 1', monthKey: '2026-12', qualifyingGpgPaise: 450000, isValidPaid: true, isRefundedOrCancelled: false },
      // Previous month must NOT carry over
      { id: 'tx_prev', customerId: 'd1', customerSerial: 'D1', customerName: 'Direct 1', monthKey: '2026-11', qualifyingGpgPaise: 900000, isValidPaid: true, isRefundedOrCancelled: false },
      // Duplicate tx id must be counted once
      { id: 'tx1', customerId: 't1', customerSerial: 'T1', customerName: 'Team 1', monthKey: '2026-12', qualifyingGpgPaise: 450000, isValidPaid: true, isRefundedOrCancelled: false },
    ],
  });
  assert.equal(teamOnly.teamQualified, true);
  assert.equal(teamOnly.personalQualified, false);
  assert.equal(teamOnly.isQualified, true);
  assert.equal(teamOnly.teamGpgPaise, 450000);
  assert.equal(teamOnly.dubaiEligible, false); // Pending confirmation

  // Personal only (direct ₹2,500)
  const personalOnly = evaluateMonthlyGpg({
    customerId: 'u1',
    monthKey: '2026-12',
    directPartnerIds: directIds,
    teamMemberIds: teamIds,
    transactions: [
      { id: 'tx2', customerId: 'd1', customerSerial: 'D1', customerName: 'Direct 1', monthKey: '2026-12', qualifyingGpgPaise: 250000, isValidPaid: true, isRefundedOrCancelled: false },
      // Self tx ignored
      { id: 'tx_self', customerId: 'u1', customerSerial: 'U1', customerName: 'Self', monthKey: '2026-12', qualifyingGpgPaise: 999900, isValidPaid: true, isRefundedOrCancelled: false },
    ],
  });
  assert.equal(personalOnly.personalQualified, true);
  assert.equal(personalOnly.teamQualified, false);
  assert.equal(personalOnly.isQualified, true);

  // Neither qualified
  const neither = evaluateMonthlyGpg({
    customerId: 'u1',
    monthKey: '2026-12',
    directPartnerIds: directIds,
    teamMemberIds: teamIds,
    transactions: [
      { id: 'tx3', customerId: 'd1', customerSerial: 'D1', customerName: 'Direct 1', monthKey: '2026-12', qualifyingGpgPaise: 200000, isValidPaid: true, isRefundedOrCancelled: false },
      { id: 'tx_ref', customerId: 't1', customerSerial: 'T1', customerName: 'Team 1', monthKey: '2026-12', qualifyingGpgPaise: 500000, isValidPaid: true, isRefundedOrCancelled: true },
    ],
  });
  assert.equal(neither.isQualified, false);
  assert.equal(neither.statusLabel, 'NOT QUALIFIED');
  assert.equal(neither.teamRemainingPaise, 250000); // ₹4,500 - ₹2,000
  assert.equal(neither.personalRemainingPaise, 50000); // ₹2,500 - ₹2,000
});

// 12. Matrix level reallocation (strictly along parentCustomerId, never sponsorCustomerId)
test('Matrix reallocation walks parentCustomerId across consecutive ineligible & absent levels', () => {
  const customers = [
    makeCustomer('root', { category: 'C' }),
    makeCustomer('p1', { category: 'C' }), // GPG ineligible
    makeCustomer('p2', { category: 'F' }), // Package F without Premium
    makeCustomer('src', { category: 'C', sponsorCustomerId: 'outside_sponsor' }),
    makeCustomer('outside_sponsor', { category: 'C' }),
  ];
  const placements = [
    makePlacement('root', null, 0, 1, { childCustomerIds: ['p1'] }),
    makePlacement('p1', 'root', 1, 1, { childCustomerIds: ['p2'] }),
    makePlacement('p2', 'p1', 2, 1, { childCustomerIds: ['src'] }),
    makePlacement('src', 'p2', 3, 1, { sponsorCustomerId: 'outside_sponsor' }),
  ];
  const gpgMap = new Map<string, boolean>([
    ['root', true],
    ['p1', false],
    ['p2', true],
    ['src', true],
    ['outside_sponsor', true],
  ]);

  const res = resolveMatrixLevelAllocations({
    sourceCustomerId: 'src',
    treeId: 'main',
    levelSharesPaise: [
      { level: 1, sharePaise: 100000 }, // p2 (F without Premium) -> skips p1 (GPG fail) -> root
      { level: 2, sharePaise: 200000 }, // p1 (GPG fail) -> root
      { level: 3, sharePaise: 300000 }, // root (eligible)
      { level: 4, sharePaise: 400000 }, // ABSENT -> root
    ],
    placements,
    customers,
    gpgQualifiedByCustomerId: gpgMap,
  });

  assert.equal(res[0].actualRecipientId, 'root');
  assert.equal(res[0].isReallocated, true);
  assert.notEqual(res[0].actualRecipientId, 'outside_sponsor');
  assert.equal(res[1].actualRecipientId, 'root');
  assert.equal(res[1].isReallocated, true);
  assert.equal(res[2].actualRecipientId, 'root');
  assert.equal(res[2].isReallocated, false);
  assert.equal(res[3].presence, 'ABSENT');
  assert.equal(res[3].actualRecipientId, 'root');
  assert.ok(res[3].explanationText.includes('ABSENT'));
});

// 13. No eligible upline -> HOLD_NO_ELIGIBLE_UPLINE
test('Matrix reallocation holds safely when no eligible GPG-qualified upline exists', () => {
  const customers = [
    makeCustomer('root', { category: 'C' }),
    makeCustomer('src', { category: 'C' }),
  ];
  const placements = [
    makePlacement('root', null, 0, 1, { childCustomerIds: ['src'] }),
    makePlacement('src', 'root', 1, 1),
  ];
  const res = resolveMatrixLevelAllocations({
    sourceCustomerId: 'src',
    treeId: 'main',
    levelSharesPaise: [{ level: 1, sharePaise: 150000 }],
    placements,
    customers,
    gpgQualifiedByCustomerId: new Map([['root', false]]),
  });
  assert.equal(res[0].status, 'HOLD_NO_ELIGIBLE_UPLINE');
  assert.equal(res[0].actualRecipientId, null);
  assert.equal(res[0].reallocatedPaise, 0);
});

// 14. Refund reversal plan (append-only)
test('Refund reversal plan differentiates settled negative recovery vs unpaid cancel', () => {
  const comms = [
    makeCommission('c1', 'u1', 1000, 100, 900, { packageAllocationId: 'alloc_x' }),
    makeCommission('c2', 'u2', 500, 50, 0, { packageAllocationId: 'alloc_x' }),
  ];
  const plan = buildRefundReversalPlan({
    packageAllocationId: 'alloc_x',
    reason: 'Order refunded',
    commissions: comms,
  });
  assert.equal(plan.entries.length, 2);
  assert.equal(plan.settledRecoveryRequiredPaise, 90000);
  assert.equal(plan.unpaidCancelledPaise, 45000);
  assert.equal(plan.totalReversalPaise, -135000);
  assert.equal(plan.entries[0].strategy, 'NEGATIVE_RECOVERY_ADJUSTMENT');
  assert.equal(plan.entries[1].strategy, 'CANCEL_UNPAID');
  assert.equal(plan.entries[0].idempotencyKey, 'reversal::alloc_x::c1');
});

// 15. Matrix Integrity Checker — healthy tree
test('Matrix integrity checker passes a clean, synchronized tree', () => {
  const report = checkMatrixTreeIntegrity({
    tree: makeTree(),
    customers: [makeCustomer('r'), makeCustomer('a'), makeCustomer('b')],
    placements: [
      makePlacement('r', null, 0, 1, { childCustomerIds: ['a', 'b'] }),
      makePlacement('a', 'r', 1, 1),
      makePlacement('b', 'r', 1, 2),
    ],
  });
  assert.equal(report.healthy, true);
  assert.equal(report.errorCount, 0);
  assert.equal(report.warningCount, 0);
  assert.equal(report.totalNodes, 3);
  assert.equal(report.rootCount, 1);
  assert.equal(report.maxOccupiedDepth, 1);
});

// 16. Matrix Integrity Checker — detects structural anomalies
test('Matrix integrity checker detects duplicates, missing parent, depth, slot, cycle, desync, multiple roots, F-without-Premium', () => {
  const report = checkMatrixTreeIntegrity({
    tree: makeTree({ maxDepth: 2, positionsPerParent: 2 }),
    customers: [
      makeCustomer('r1'),
      makeCustomer('r2'),
      makeCustomer('dup'),
      makeCustomer('f_bad', { category: 'F' }),
      makeCustomer('cycA'),
      makeCustomer('cycB'),
    ],
    placements: [
      makePlacement('r1', null, 0, 1, { childCustomerIds: ['missing_child'] }), // desync + multi-root
      makePlacement('r2', null, 0, 1), // multi-root
      makePlacement('dup', 'r1', 1, 1),
      makePlacement('dup', 'r1', 1, 2), // duplicate customer
      makePlacement('f_bad', 'r1', 3, 1, { isEligible: true }), // depth + dup slot + F-without-Premium
      makePlacement('orphan', 'no_parent', 1, 3), // missing customer + missing parent + pos out of range
      makePlacement('cycA', 'cycB', 1, 1),
      makePlacement('cycB', 'cycA', 2, 1), // circular reference
    ],
  });

  const codes = new Set(report.issues.map((i) => i.code));
  assert.equal(report.healthy, false);
  assert.ok(codes.has('MULTIPLE_ROOTS'));
  assert.ok(codes.has('DUPLICATE_CUSTOMER_IN_TREE'));
  assert.ok(codes.has('DUPLICATE_SLOT_UNDER_PARENT'));
  assert.ok(codes.has('DEPTH_EXCEEDED'));
  assert.ok(codes.has('MISSING_PARENT'));
  assert.ok(codes.has('MISSING_CUSTOMER_RECORD'));
  assert.ok(codes.has('POSITION_OUT_OF_RANGE'));
  assert.ok(codes.has('CIRCULAR_REFERENCE'));
  assert.ok(codes.has('CHILD_ARRAY_DESYNC'));
  assert.ok(codes.has('INELIGIBLE_F_WITHOUT_PREMIUM'));
});

// 17. 28-field Customer Income Profile reconciliation
test('buildCustomerIncomeProfile reconciles gross - deductions = net and paid + pending + blocked = net', () => {
  const sponsor = makeCustomer('sp', { category: 'C' });
  const parent = makeCustomer('mp', { category: 'C' });
  const member = makeCustomer('m1', {
    category: 'C',
    sponsorCustomerId: 'sp',
  });
  const direct = makeCustomer('d1', {
    category: 'C',
    sponsorCustomerId: 'm1',
  });

  const profile = buildCustomerIncomeProfile({
    customerId: 'm1',
    monthKey: '2026-12',
    customers: [sponsor, parent, member, direct],
    placements: [
      makePlacement('mp', null, 0, 1, { childCustomerIds: ['m1'] }),
      makePlacement('m1', 'mp', 1, 1, { sponsorCustomerId: 'sp' }),
    ],
    allocations: [makeAllocation('al_d1', 'd1', 'C', 101000, '2026-12-03T00:00:00.000Z')],
    commissions: [
      makeCommission('cm1', 'm1', 1000, 100, 900, { commissionType: 'matrix', commissionSourceTag: 'matrix' }),
      makeCommission('cm2', 'm1', 2000, 200, 0, { commissionType: 'matrix', commissionSourceTag: 'matrix' }),
      makeCommission('cm3', 'm1', 500, 0, 0, { commissionType: 'matrix', commissionSourceTag: 'rapid_money' }),
      makeCommission('cm4', 'm1', 400, 40, 360, { commissionType: 'matrix', commissionSourceTag: 'binary_matching' }),
    ],
    settlements: [],
  });

  assert.ok(profile !== null);
  assert.equal(profile.sponsorId, 'sp');
  assert.equal(profile.matrixParentId, 'mp');
  assert.equal(profile.gpgEvaluation.isQualified, true);
  assert.equal(profile.grossIncomePaise - profile.deductionsPaise, profile.netIncomePaise);
  assert.equal(profile.paidIncomePaise + profile.pendingIncomePaise + profile.blockedIncomePaise, profile.netIncomePaise);
  assert.equal(profile.rapidMoneyIncomePaise, 50000);
  assert.equal(profile.legacyBinaryIncomePaise, 40000);
  assert.equal(profile.matrixIncomePaise, 300000);
  assert.equal(profile.directReferralCount, 1);
  assert.equal(profile.qualifyingCCount, 1);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) {
  process.exit(1);
}
