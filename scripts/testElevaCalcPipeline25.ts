/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — 25 Independent Calculation Engine & Reconciliation Tests
 * (Pre-PostgreSQL Phase)
 */

import assert from 'node:assert/strict';
import {
  applyBasisPoints,
  calculateAuthoritativePackageSplit,
  calculateLevelCommissionWithGpgRule,
  calculateSeniorOverrides,
  evaluateAuthoritativeGpg,
  evaluateAuthoritativeRank,
  DEFAULT_MATRIX_STRUCTURAL_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  RANK_BV_THRESHOLDS_PAISE,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import {
  DEFAULT_LOCKED_CALCULATION_CONFIG,
  applyAdminConfigUpdate,
  approveCalculationBatchState,
  buildIndividualMemberStatement,
  createBvReversalEntry,
  executeAuthoritativeCalculationBatch,
  filterStatementLines,
  getMatrixAncestors4x5,
  postOrderDispatchBv,
  recordActualPaymentState,
  registerMonthlyGpgRenewal,
  rejectCalculationBatchState,
  validate4x5Placement,
  validateMlmCalculationConfig,
  type BvLedgerEntry,
  type CalculationRuleConfig,
  type MonthlyGpgRenewalRecord,
  type PipelineMember,
  type PipelineOrder,
} from '../src/utils/elevaCalculationPipeline.ts';

let passed = 0;
let failed = 0;

function test(num: number, name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`[PASS] ${num}. ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`[FAIL] ${num}. ${name}`);
    console.error('  ', err instanceof Error ? err.message : err);
  }
}

// Explicit [TEST-ONLY] approved config used strictly for math verification in tests
const TEST_APPROVED_CONFIG: CalculationRuleConfig = {
  configVersion: 'test-math-l1-l6-v2',
  effectiveFrom: '2026-12-01',
  approvedBy: 'test-owner',
  ownerApproved: true,
  levelRatesBps: [
    { level: 1, rateBps: 500 },
    { level: 2, rateBps: 1000 },
    { level: 3, rateBps: 800 },
    { level: 4, rateBps: 700 },
    { level: 5, rateBps: 600 },
    { level: 6, rateBps: 600 },
  ],
  levelRatesApproved: true,
  optionalL6Enabled: false,
  optionalL6RateBps: null,
  optionalL6Approved: false,
  tdsRateBps: 1000,
  tdsApproved: true,
  packageGstBps: { C: 0, B: 0, F: 0 },
  packageGstApproved: true,
  dubaiRateBps: 0,
  dubaiApproved: true,
  packageFSplitApproved: false,
};

function makeFixtureMembers(): PipelineMember[] {
  return [
    {
      accountId: 'm-root',
      userNumber: 'ET-001',
      fullName: 'Senior C Root',
      packageCode: 'C',
      status: 'active',
      paymentVerified: true,
      previousRank: 'COUNT',
      sponsorAccountId: null,
      placementParentAccountId: null,
      treeLineHeadCode: 'HEAD-1',
      isSeniorS: true,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'm-srb',
      userNumber: 'ET-002',
      fullName: 'Senior B Mid',
      packageCode: 'C',
      status: 'active',
      paymentVerified: true,
      previousRank: 'BARON',
      sponsorAccountId: 'm-root',
      placementParentAccountId: 'm-root',
      positionIndex: 1,
      isSeniorS: true,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'm-active',
      userNumber: 'ET-003',
      fullName: 'Active Member GPG',
      packageCode: 'C',
      status: 'active',
      paymentVerified: true,
      previousRank: 'COUNT',
      sponsorAccountId: 'm-root', // Sponsor !== Placement Parent!
      placementParentAccountId: 'm-srb',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'm-nongpg',
      userNumber: 'ET-004',
      fullName: 'Non-GPG Member',
      packageCode: 'B',
      status: 'active',
      paymentVerified: true,
      previousRank: 'BARON',
      sponsorAccountId: 'm-srb',
      placementParentAccountId: 'm-active',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
    {
      accountId: 'm-buyer',
      userNumber: 'ET-005',
      fullName: 'Package F Buyer',
      packageCode: 'F',
      status: 'active',
      paymentVerified: true,
      previousRank: 'FRANCHISE',
      sponsorAccountId: 'm-active',
      placementParentAccountId: 'm-nongpg',
      positionIndex: 1,
      isSeniorS: false,
      isActive: true,
      isPresent: true,
    },
  ];
}

function makeFixtureRenewals(monthKey: string): MonthlyGpgRenewalRecord[] {
  return [
    { renewalId: 'r1', accountId: 'm-root', monthKey, gpgType: 'team', paidAmountPaise: 400100, paymentVerified: true, timestamp: '2026-12-02T00:00:00Z' },
    { renewalId: 'r2', accountId: 'm-srb', monthKey, gpgType: 'personal', paidAmountPaise: 200100, paymentVerified: true, timestamp: '2026-12-02T00:00:00Z' },
    { renewalId: 'r3', accountId: 'm-active', monthKey, gpgType: 'personal', paidAmountPaise: 200100, paymentVerified: true, timestamp: '2026-12-02T00:00:00Z' },
  ];
}

function makeBaseOrder(): PipelineOrder {
  return {
    orderId: 'ORD-1001',
    accountId: 'm-buyer',
    monthKey: '2026-12',
    status: 'billed',
    paymentVerified: true,
    approvedAt: '2026-12-05T10:00:00Z',
    billedAt: '2026-12-05T11:00:00Z',
    lines: [{ sku: 'SKU-SUIT', productName: 'Textile Set', unitBvPaise: 2500000, orderedQty: 4, alreadyDispatchedQty: 0 }],
  };
}

test(1, 'Package C (₹1,01,000) L1–L6 (42%) shows transparent SHORTAGE −₹20,590.00', () => {
  const c = calculateAuthoritativePackageSplit({ packageCode: 'C' });
  assert.equal(c.basePricePaise, 10100000);
  assert.equal(c.rapidMoneyPaise, 2086000);
  assert.equal(c.productAllocationPaise, 4040000);
  assert.equal(c.directUplinePaise, 1791000);
  assert.equal(c.levelPoolL1ToL6Paise, 4242000);
  assert.equal(c.shortagePaise, 2059000);
  assert.equal(c.allocationStatus, 'SHORTAGE');
  assert.equal(c.ownerApproved, false);
});

test(2, 'Package B (₹25,000) L1–L6 (42%) shows transparent EXCESS +₹1,250.00', () => {
  const b = calculateAuthoritativePackageSplit({ packageCode: 'B' });
  assert.equal(b.basePricePaise, 2500000);
  assert.equal(b.rapidMoneyPaise, 700000);
  assert.equal(b.productAllocationPaise, 625000);
  assert.equal(b.directUplinePaise, 0);
  assert.equal(b.levelPoolL1ToL6Paise, 1050000);
  assert.equal(b.excessPaise, 125000);
  assert.equal(b.allocationStatus, 'EXCESS');
  assert.equal(b.rapidMoneyPaise + b.productAllocationPaise + b.levelPoolL1ToL6Paise + b.excessPaise, 2500000);
});

test(3, 'Package F legacy ₹7,000 is ineligible until upgraded', () => {
  const f = calculateAuthoritativePackageSplit({ packageCode: 'F' });
  assert.equal(f.basePricePaise, 700000);
  assert.equal(f.commissionEligible, false);
  assert.equal(f.rapidMoneyPaise, 0);
  assert.equal(f.productAllocationPaise, 0);
  assert.equal(f.directUplinePaise, 0);
});

test(4, 'Personal GPG ₹2,001 @ 41% grants max 1 Shirt + 1 Pant', () => {
  const g = evaluateAuthoritativeGpg({ accountId: 'a1', monthKey: '2026-12', personalPaidPaise: 200100, teamPaidPaise: 0 });
  assert.equal(g.isQualified, true);
  assert.equal(g.activeGpgType, 'personal');
  assert.equal(g.gpgGrossPaise, applyBasisPoints(200100, 4100)); // 82041 paise = ₹820.41
  assert.equal(g.shirtEntitlementQty, 1);
  assert.equal(g.pantEntitlementQty, 1);
});

test(5, 'Team GPG ₹4,001 @ 41% grants max 1 Shirt + 1 Pant (mutually exclusive)', () => {
  const g = evaluateAuthoritativeGpg({ accountId: 'a1', monthKey: '2026-12', personalPaidPaise: 200100, teamPaidPaise: 400100 });
  assert.equal(g.isQualified, true);
  assert.equal(g.activeGpgType, 'team');
  assert.equal(g.gpgGrossPaise, applyBasisPoints(400100, 4100)); // 164041 paise = ₹1,640.41
  assert.equal(g.shirtEntitlementQty, 1);
  assert.equal(g.pantEntitlementQty, 1);
});

test(6, '4x6 Matrix validates width 4 and max depth 6 (L7 blocked)', () => {
  assert.equal(DEFAULT_MATRIX_WIDTH, 4);
  assert.equal(DEFAULT_MATRIX_STRUCTURAL_DEPTH, 6);
  const members = makeFixtureMembers();
  const ok = validate4x5Placement(members, members[4]);
  assert.equal(ok.ok, true);
  const badSlot = validate4x5Placement(members, { ...members[4], accountId: 'm-extra', positionIndex: 5 });
  assert.equal(badSlot.ok, false);
  const depth5Node = { ...members[4], accountId: 'm-l5', placementParentAccountId: 'm-buyer', positionIndex: 1 };
  const depth6Node = { ...members[4], accountId: 'm-l6', placementParentAccountId: 'm-l5', positionIndex: 1 };
  const withL5 = [...members, depth5Node];
  assert.equal(validate4x5Placement(withL5, depth6Node).ok, true);
  const withL6 = [...withL5, depth6Node];
  const blockedL7 = validate4x5Placement(withL6, { ...members[4], accountId: 'm-l7', placementParentAccountId: 'm-l6', positionIndex: 1 });
  assert.equal(blockedL7.ok, false);
});

test(7, 'Sponsor and Placement Parent remain strictly separate', () => {
  const members = makeFixtureMembers();
  const active = members.find((m) => m.accountId === 'm-active')!;
  assert.equal(active.sponsorAccountId, 'm-root');
  assert.equal(active.placementParentAccountId, 'm-srb');
  const ancestors = getMatrixAncestors4x5(new Map(members.map((m) => [m.accountId, m])), 'm-active');
  assert.equal(ancestors[0].member.accountId, 'm-srb');
  assert.equal(ancestors[1].member.accountId, 'm-root');
});

test(8, 'Rolling 3-month BV counts strictly target + previous 2 months', () => {
  const r = evaluateAuthoritativeRank({
    accountId: 'm-1',
    currentCategory: 'C',
    previousRank: 'COUNT',
    directPartners: [],
    targetMonthKey: '2026-12',
    teamBvByMonthPaise: [
      { monthKey: '2026-09', eligibleMixedBvPaise: 100000000 }, // excluded (4th month back)
      { monthKey: '2026-10', eligibleMixedBvPaise: 50000000 },
      { monthKey: '2026-11', eligibleMixedBvPaise: 55000000 },
      { monthKey: '2026-12', eligibleMixedBvPaise: 50000000 },
    ],
  });
  assert.equal(r.rolling3MonthTeamBvPaise, 155000000);
  assert.equal(r.rolling3MonthTeamBvPaise, RANK_BV_THRESHOLDS_PAISE.marg3MonthBvPaise);
  assert.equal(r.marquessQualified, true);
  assert.equal(r.achievedRank, 'MARQUESS');
});

test(9, 'Pre-Marquess strictly requires 4 unique direct Category C at Count 41% (no 3C+1B shortcut)', () => {
  const shortcutAttempt = evaluateAuthoritativeRank({
    accountId: 'm-c',
    currentCategory: 'C',
    previousRank: 'COUNT',
    targetMonthKey: '2026-12',
    teamBvByMonthPaise: [],
    directPartners: [
      { accountId: 'd1', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd2', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd3', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd4', packageCode: 'B', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'BARON' },
    ],
  });
  assert.equal(shortcutAttempt.preMarquessQualified, false);

  const fourUniqueC = evaluateAuthoritativeRank({
    accountId: 'm-c',
    currentCategory: 'C',
    previousRank: 'COUNT',
    targetMonthKey: '2026-12',
    teamBvByMonthPaise: [],
    directPartners: [
      { accountId: 'd1', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd2', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd3', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd4', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'd4', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' }, // dup ignored
    ],
  });
  assert.equal(fourUniqueC.preMarquessQualified, true);
  assert.equal(fourUniqueC.achievedRank, 'PRE_MARQUESS');
});

test(10, 'Senior S with one eligible Senior deducts 2% (₹1,000 -> ₹20, remaining ₹980)', () => {
  const res = calculateSeniorOverrides({
    originalLowerRankIncomePaise: 100000,
    uplineSeniors: [{ accountId: 's1', isSeniorS: true, isActive: true, isPresent: true }],
  });
  assert.equal(res.eligibleSeniorCount, 1);
  assert.equal(res.totalOverridePaise, 2000);
  assert.equal(res.originalLowerRankIncomePaise - res.totalOverridePaise, 98000);
});

test(11, 'Senior S with two eligible Seniors deducts 2% each (₹1,000 -> ₹20 + ₹20, remaining ₹960)', () => {
  const res = calculateSeniorOverrides({
    originalLowerRankIncomePaise: 100000,
    uplineSeniors: [
      { accountId: 'sb', isSeniorS: true, isActive: true, isPresent: true },
      { accountId: 'sc', isSeniorS: true, isActive: true, isPresent: true },
    ],
  });
  assert.equal(res.eligibleSeniorCount, 2);
  assert.equal(res.lines[0].overrideAmountPaise, 2000);
  assert.equal(res.lines[1].overrideAmountPaise, 2000);
  assert.equal(res.totalOverridePaise, 4000);
  assert.equal(res.originalLowerRankIncomePaise - res.totalOverridePaise, 96000);
});

test(12, 'Inactive Senior is excluded from 2% override', () => {
  const res = calculateSeniorOverrides({
    originalLowerRankIncomePaise: 100000,
    uplineSeniors: [{ accountId: 's-inact', isSeniorS: true, isActive: false, isPresent: true }],
  });
  assert.equal(res.eligibleSeniorCount, 0);
  assert.equal(res.totalOverridePaise, 0);
  assert.equal(res.lines[0].eligible, false);
});

test(13, 'Absent Senior is excluded from 2% override', () => {
  const res = calculateSeniorOverrides({
    originalLowerRankIncomePaise: 100000,
    uplineSeniors: [{ accountId: 's-abs', isSeniorS: true, isActive: true, isPresent: false }],
  });
  assert.equal(res.eligibleSeniorCount, 0);
  assert.equal(res.totalOverridePaise, 0);
  assert.equal(res.lines[0].eligible, false);
});

test(14, 'Non-GPG routes 100% payable income to Company Reserve (no 5pp deduction)', () => {
  const r = calculateLevelCommissionWithGpgRule({
    bvPaise: 1000000,
    fullRateBps: 1000,
    gpgActive: false,
    commissionEligible: true,
  });
  assert.equal(r.memberPayablePaise, 0);
  assert.equal(r.companyReservePaise, 100000);
  assert.equal(r.reserveRateBps, 1000);
});

test(15, 'Partial dispatch posts ONLY eligible dispatched quantities (unverified/cancelled = 0 BV)', () => {
  const unverified = postOrderDispatchBv([], { order: { ...makeBaseOrder(), paymentVerified: false }, dispatchItems: [{ sku: 'SKU-SUIT', dispatchQty: 1 }], dispatchSeq: 1, actorId: 'a' });
  assert.equal(unverified.ok, false);
  const cancelled = postOrderDispatchBv([], { order: { ...makeBaseOrder(), status: 'cancelled' }, dispatchItems: [{ sku: 'SKU-SUIT', dispatchQty: 1 }], dispatchSeq: 1, actorId: 'a' });
  assert.equal(cancelled.ok, false);
  const partial = postOrderDispatchBv([], { order: makeBaseOrder(), dispatchItems: [{ sku: 'SKU-SUIT', dispatchQty: 2 }], dispatchSeq: 1, actorId: 'a' });
  assert.equal(partial.ok, true);
  if (partial.ok) assert.equal(partial.postedTotalBvPaise, 5000000);
});

test(16, 'Duplicate dispatch prevention skips already-posted cumulative qty/seq', () => {
  const order = makeBaseOrder();
  const first = postOrderDispatchBv([], { order, dispatchItems: [{ sku: 'SKU-SUIT', dispatchQty: 2 }], dispatchSeq: 1, actorId: 'a' });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const dup = postOrderDispatchBv(first.newEntries, { order, dispatchItems: [{ sku: 'SKU-SUIT', dispatchQty: 2 }], dispatchSeq: 1, actorId: 'a' });
  assert.equal(dup.ok, true);
  if (dup.ok) {
    assert.equal(dup.newEntries.length, 0);
    assert.equal(dup.skippedDuplicates.length, 1);
  }
});

test(17, 'Duplicate BV prevention & duplicate monthly GPG renewal prevention', () => {
  const r1: MonthlyGpgRenewalRecord = { renewalId: 'r1', accountId: 'm1', monthKey: '2026-12', gpgType: 'personal', paidAmountPaise: 200100, paymentVerified: true, timestamp: '2026-12-01T00:00:00Z' };
  const ok = registerMonthlyGpgRenewal([], r1);
  assert.equal(ok.ok, true);
  const dup = registerMonthlyGpgRenewal([r1], { ...r1, renewalId: 'r2' });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, 'DUPLICATE_MONTHLY_RENEWAL');
});

test(18, 'Duplicate income prevention catches repeated idempotency keys in batch', () => {
  const members = makeFixtureMembers();
  const renewals = makeFixtureRenewals('2026-12');
  const bv: BvLedgerEntry[] = [{
    bvEntryId: 'bv1', ledgerRef: 'BVL-1', idempotencyKey: 'bv::1', entryType: 'dispatch_credit',
    orderId: 'o1', accountId: 'm-buyer', monthKey: '2026-12', sku: 'S1', qty: 1, unitBvPaise: 10000000, amountPaise: 10000000,
    reversalOfEntryId: null, reason: 'ok', actorId: 'a', timestamp: '2026-12-10T00:00:00Z',
  }];
  const b1 = executeAuthoritativeCalculationBatch({ monthKey: '2026-12', members, bvLedger: bv, renewals, config: TEST_APPROVED_CONFIG, actorId: 'a' });
  const existingKeys = new Set(b1.lines.map((l) => l.idempotencyKey));
  const b2 = executeAuthoritativeCalculationBatch({ monthKey: '2026-12', members, bvLedger: bv, renewals, config: TEST_APPROVED_CONFIG, actorId: 'a', existingIdempotencyKeys: existingKeys });
  assert.ok(b2.reconciliation.duplicateIdempotencyKeys.length > 0);
  assert.equal(b2.lines.length, 0);
});

test(19, 'Missing L1–L6 / Owner Approval configuration locks batch as BLOCKED_MISSING_CONFIG', () => {
  const validation = validateMlmCalculationConfig(DEFAULT_LOCKED_CALCULATION_CONFIG);
  assert.equal(validation.status, 'PENDING_LOCKED');
  assert.equal(validation.readyForLivePayout, false);
  assert.ok(validation.missingConfigs.some((m) => m.key === 'L1_L6_RATES'));
  assert.ok(validation.missingConfigs.some((m) => m.key === 'OWNER_APPROVAL_PENDING'));

  const batch = executeAuthoritativeCalculationBatch({
    monthKey: '2026-12',
    members: makeFixtureMembers(),
    bvLedger: [{
      bvEntryId: 'bv1', ledgerRef: 'BVL-1', idempotencyKey: 'bv::1', entryType: 'dispatch_credit',
      orderId: 'o1', accountId: 'm-buyer', monthKey: '2026-12', sku: 'S1', qty: 1, unitBvPaise: 5000000, amountPaise: 5000000,
      reversalOfEntryId: null, reason: 'ok', actorId: 'a', timestamp: '2026-12-10T00:00:00Z',
    }],
    renewals: makeFixtureRenewals('2026-12'),
    config: DEFAULT_LOCKED_CALCULATION_CONFIG,
    actorId: 'a',
  });
  assert.equal(batch.status, 'BLOCKED_MISSING_CONFIG');
  const approveAttempt = approveCalculationBatchState(batch, { actorId: 'admin', canApprove: true });
  assert.equal(approveAttempt.ok, false);
});

test(20, 'Missing TDS, GST, and Dubai configurations are flagged explicitly', () => {
  const validation = validateMlmCalculationConfig(DEFAULT_LOCKED_CALCULATION_CONFIG);
  const keys = validation.missingConfigs.map((m) => m.key);
  assert.ok(keys.includes('TDS_RATE'));
  assert.ok(keys.includes('PACKAGE_GST'));
  assert.ok(keys.includes('DUBAI_SIDE_RATE'));
  assert.ok(keys.includes('PACKAGE_F_SPLIT'));
});

test(21, 'Rounding and paise precision uses BigInt half-away-from-zero', () => {
  assert.equal(applyBasisPoints(100, 250), 3); // 2.5 -> 3 paise (half away from zero)
  assert.equal(applyBasisPoints(200100, 4100), 82041); // ₹2,001 * 41% = ₹820.41 exact
  assert.equal(applyBasisPoints(400100, 4100), 164041); // ₹4,001 * 41% = ₹1,640.41 exact
});

test(22, 'Reversal creates immutable negative entry without deleting original BV', () => {
  const disp = postOrderDispatchBv([], { order: makeBaseOrder(), dispatchItems: [{ sku: 'SKU-SUIT', dispatchQty: 1 }], dispatchSeq: 1, actorId: 'a' });
  assert.equal(disp.ok, true);
  if (!disp.ok) return;
  const rev = createBvReversalEntry(disp.newEntries, { originalEntryId: disp.newEntries[0].bvEntryId, reason: 'Returned damaged stock', actorId: 'admin' });
  assert.equal(rev.ok, true);
  if (!rev.ok) return;
  const combined = [...disp.newEntries, rev.entry];
  assert.equal(combined.length, 2); // original preserved!
  assert.equal(combined.reduce((s, e) => s + e.amountPaise, 0), 0);
  const doubleRev = createBvReversalEntry(combined, { originalEntryId: disp.newEntries[0].bvEntryId, reason: 'Again', actorId: 'admin' });
  assert.equal(doubleRev.ok, false);
});

test(23, 'Individual member statement reconciles with provenance & filters', () => {
  const members = makeFixtureMembers();
  const bv: BvLedgerEntry[] = [{
    bvEntryId: 'bv-stmt', ledgerRef: 'BVL-S', idempotencyKey: 'bv::s', entryType: 'dispatch_credit',
    orderId: 'o1', accountId: 'm-buyer', monthKey: '2026-12', sku: 'S1', qty: 1, unitBvPaise: 10000000, amountPaise: 10000000,
    reversalOfEntryId: null, reason: 'ok', actorId: 'a', timestamp: '2026-12-10T00:00:00Z',
  }];
  const batch = executeAuthoritativeCalculationBatch({ monthKey: '2026-12', members, bvLedger: bv, renewals: makeFixtureRenewals('2026-12'), config: TEST_APPROVED_CONFIG, actorId: 'admin' });
  const st = buildIndividualMemberStatement({ batch, member: members[2], allMembers: members }); // m-active
  assert.ok(st);
  assert.equal(st.reconciled, true);
  assert.ok(st.lines.length > 0);
  assert.ok(st.lines.every((l) => l.formula && l.sourceTransactionId && l.calculationBatchId && l.ruleConfigVersion && l.ledgerReference));
  const filtered = filterStatementLines(st.lines, { txType: 'senior_override_deduction' });
  assert.equal(filtered.length, 2); // Senior B and Senior C
});

test(24, 'Batch-wise reconciliation proves zero unexplained difference', () => {
  const members = makeFixtureMembers();
  const bv: BvLedgerEntry[] = [{
    bvEntryId: 'bv-rec', ledgerRef: 'BVL-R', idempotencyKey: 'bv::r', entryType: 'dispatch_credit',
    orderId: 'o1', accountId: 'm-buyer', monthKey: '2026-12', sku: 'S1', qty: 1, unitBvPaise: 10000000, amountPaise: 10000000,
    reversalOfEntryId: null, reason: 'ok', actorId: 'a', timestamp: '2026-12-10T00:00:00Z',
  }];
  const batch = executeAuthoritativeCalculationBatch({ monthKey: '2026-12', members, bvLedger: bv, renewals: makeFixtureRenewals('2026-12'), config: TEST_APPROVED_CONFIG, actorId: 'admin' });
  assert.equal(batch.reconciliation.isReconciled, true);
  assert.equal(batch.reconciliation.unexplainedDifferencePaise, 0);
  assert.equal(batch.reconciliation.duplicateIdempotencyKeys.length, 0);
  assert.equal(batch.reconciliation.negativeBalanceViolations.length, 0);
  assert.equal(batch.reconciliation.doubleDeductionViolations.length, 0);
  assert.equal(
    batch.reconciliation.totalGeneratedIncomePaise,
    batch.reconciliation.memberAllocationsNetPaise +
      batch.reconciliation.seniorOverridesPaise +
      batch.reconciliation.companyReservePaise +
      batch.reconciliation.tdsDeductionsPaise
  );
});

test(25, 'Admin approval & payment lifecycle blocks premature/duplicate payment and enforces rules.manage', () => {
  const deniedCfg = applyAdminConfigUpdate({ previous: DEFAULT_LOCKED_CALCULATION_CONFIG, next: TEST_APPROVED_CONFIG, actorId: 'u1', actorRole: 'support_admin', canManageRules: false, reason: 'Unauthorized change' });
  assert.equal(deniedCfg.ok, false);

  const members = makeFixtureMembers();
  const bv: BvLedgerEntry[] = [{
    bvEntryId: 'bv-pay', ledgerRef: 'BVL-P', idempotencyKey: 'bv::p', entryType: 'dispatch_credit',
    orderId: 'o1', accountId: 'm-buyer', monthKey: '2026-12', sku: 'S1', qty: 1, unitBvPaise: 10000000, amountPaise: 10000000,
    reversalOfEntryId: null, reason: 'ok', actorId: 'a', timestamp: '2026-12-10T00:00:00Z',
  }];
  const batch = executeAuthoritativeCalculationBatch({ monthKey: '2026-12', members, bvLedger: bv, renewals: makeFixtureRenewals('2026-12'), config: TEST_APPROVED_CONFIG, actorId: 'admin' });
  assert.equal(batch.status, 'PENDING_APPROVAL'); // NEVER marked Paid on compute!

  const earlyPay = recordActualPaymentState(batch, { accountId: 'm-active', amountPaise: 1000, paymentMethod: 'BANK', paymentReference: 'REF-1', actorId: 'admin', canPay: true });
  assert.equal(earlyPay.ok, false);

  const approved = approveCalculationBatchState(batch, { actorId: 'admin', canApprove: true });
  assert.equal(approved.ok, true);
  if (!approved.ok) return;
  assert.equal(approved.batch.status, 'APPROVED');

  const rejectApproved = rejectCalculationBatchState(approved.batch, { actorId: 'admin', canApprove: true, reason: 'Too late' });
  assert.equal(rejectApproved.ok, false);

  const walletAmt = approved.batch.walletBalancesByAccountPaise['m-active'];
  assert.ok(walletAmt > 0);
  const paid = recordActualPaymentState(approved.batch, { accountId: 'm-active', amountPaise: walletAmt, paymentMethod: 'BANK', paymentReference: 'REF-1', actorId: 'admin', canPay: true });
  assert.equal(paid.ok, true);
  if (!paid.ok) return;

  const dupPay = recordActualPaymentState(paid.batch, { accountId: 'm-active', amountPaise: walletAmt, paymentMethod: 'BANK', paymentReference: 'REF-1', actorId: 'admin', canPay: true });
  assert.equal(dupPay.ok, false);
  assert.equal(paid.batch.walletBalancesByAccountPaise['m-active'], 0);
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (Total: ${passed + failed})`);
if (failed > 0) process.exit(1);
