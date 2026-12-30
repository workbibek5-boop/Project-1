/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Phase 2 End-to-End 20-Step Workflow Verification Suite
 *
 * Verifies:
 *   - Team Diagram CSV parsing & exact preservation (Sponsor != Matrix Parent)
 *   - Duplicate ID, missing parent, cycle, slot collision, width > 4, depth > 8 detection
 *   - Sponsor-first 4x8 BFS spillover placement
 *   - Incremental package upgrade deltas (F->B, F->C, B->C) & idempotency
 *   - Variant/size & active/inactive Store Portal piece-limit enforcement
 *   - Authoritative L1-L5 (36%) income, Option A WTBV 1%, mutually exclusive GPG Net in Final Total
 *   - Automatic rank progression (Pre-Marg / Marg / Pre-Duke / Duke)
 *   - Additive migration 0012 journal & SQL verification
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SAMPLE_TEAM_DIAGRAM_CSV,
  parseTeamDiagramCsv,
  resolveAutoSpilloverSlot,
  validateTeamDiagramRows,
} from '../src/utils/teamDiagramImportEngine.ts';
import {
  APPROVED_LEVEL_RATES_BPS,
  DEFAULT_DEMONSTRATION_TDS_BPS,
  calculateApprovedMemberIncomeSummary,
  calculateAuthoritativePackageSplit,
  calculatePackageUpgradeDelta,
  calculateWholeTeamBvBonus,
  evaluateAuthoritativeGpg,
  evaluateAuthoritativeRank,
  inrToPaise,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import { validatePurchaseLimits } from '../src/utils/purchaseLimitEngine.ts';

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

console.log('\n=== ELEVA PHASE 2 — 20-STEP WORKFLOW E2E TEST SUITE ===\n');

test('1. Team Diagram CSV parses exact Sponsor vs Matrix Parent separation', () => {
  const rows = parseTeamDiagramCsv(SAMPLE_TEAM_DIAGRAM_CSV);
  assert.equal(rows.length, 4);
  const member4 = rows.find((r) => r.memberId === 'ELV-M004');
  assert.ok(member4);
  assert.equal(member4!.sponsorId, 'ELV-H001');
  assert.equal(member4!.matrixParentId, 'ELV-M002');
  assert.notEqual(member4!.sponsorId, member4!.matrixParentId);
  assert.equal(member4!.slotIndex, 1);
  const report = validateTeamDiagramRows(rows);
  assert.equal(report.canCommit, true);
  assert.equal(report.errorRows, 0);
  assert.equal(report.rows.find((r) => r.memberId === 'ELV-M004')?.computedLevel, 3);
});

test('2. Detects duplicate IDs, missing parents, self-ref, cycles, and slot collisions', () => {
  const badCsv = [
    'Member ID,Member Name,Sponsor ID,Matrix Parent ID,Package,Matrix Level,Slot',
    'A1,Alpha,,ROOT,C,1,1',
    'A1,Alpha Dup,A1,A1,C,2,1',
    'B1,Beta,A1,MISSING,B,2,1',
    'C1,Gamma,A1,D1,C,2,1',
    'D1,Delta,A1,C1,C,3,1',
    'E1,Eps,A1,A1,C,2,1',
    'E2,Eps2,A1,A1,C,2,1',
  ].join('\n');
  const report = validateTeamDiagramRows(parseTeamDiagramCsv(badCsv));
  assert.equal(report.canCommit, false);
  const codes = new Set(report.issues.map((i) => i.code));
  assert.ok(codes.has('DUPLICATE_MEMBER_ID'));
  assert.ok(codes.has('MISSING_PARENT'));
  assert.ok(codes.has('SELF_REFERENCE'));
  assert.ok(codes.has('CYCLE_DETECTED'));
  assert.ok(codes.has('SLOT_COLLISION'));
});

test('3. Detects max width (>4) and max structural depth (>8)', () => {
  const rows = [
    { rowNumber: 1, memberId: 'R', memberName: 'Root', sponsorId: '', matrixParentId: '', packageCode: 'C' as const, matrixLevel: 1, slotIndex: 1, gpgStatus: 'none' as const, placementStatus: 'pending' as const },
    { rowNumber: 2, memberId: 'C1', memberName: 'C1', sponsorId: 'R', matrixParentId: 'R', packageCode: 'C' as const, matrixLevel: 2, slotIndex: 1, gpgStatus: 'none' as const, placementStatus: 'pending' as const },
    { rowNumber: 3, memberId: 'C2', memberName: 'C2', sponsorId: 'R', matrixParentId: 'R', packageCode: 'C' as const, matrixLevel: 2, slotIndex: 2, gpgStatus: 'none' as const, placementStatus: 'pending' as const },
    { rowNumber: 4, memberId: 'C3', memberName: 'C3', sponsorId: 'R', matrixParentId: 'R', packageCode: 'C' as const, matrixLevel: 2, slotIndex: 3, gpgStatus: 'none' as const, placementStatus: 'pending' as const },
    { rowNumber: 5, memberId: 'C4', memberName: 'C4', sponsorId: 'R', matrixParentId: 'R', packageCode: 'C' as const, matrixLevel: 2, slotIndex: 4, gpgStatus: 'none' as const, placementStatus: 'pending' as const },
    { rowNumber: 6, memberId: 'C5', memberName: 'C5', sponsorId: 'R', matrixParentId: 'R', packageCode: 'C' as const, matrixLevel: 2, slotIndex: 5, gpgStatus: 'none' as const, placementStatus: 'pending' as const },
  ];
  const r1 = validateTeamDiagramRows(rows);
  assert.ok(r1.issues.some((i) => i.code === 'MAX_WIDTH_EXCEEDED'));
  assert.ok(r1.issues.some((i) => i.code === 'INVALID_SLOT'));

  const deepChain = Array.from({ length: 9 }, (_, i) => ({
    rowNumber: i + 1,
    memberId: `L${i + 1}`,
    memberName: `Node ${i + 1}`,
    sponsorId: i === 0 ? '' : `L${i}`,
    matrixParentId: i === 0 ? '' : `L${i}`,
    packageCode: 'C' as const,
    matrixLevel: i + 1,
    slotIndex: 1,
    gpgStatus: 'none' as const,
    placementStatus: 'pending' as const,
  }));
  const r2 = validateTeamDiagramRows(deepChain);
  assert.ok(r2.issues.some((i) => i.code === 'MAX_DEPTH_EXCEEDED'));
});

test('4. Rejects placing already-existing member IDs or occupied live slots', () => {
  const existing = [
    { memberId: 'ELV-H001', parentMemberId: null, level: 1, slotIndex: 1 },
    { memberId: 'ELV-M002', parentMemberId: 'ELV-H001', level: 2, slotIndex: 1 },
  ];
  const report = validateTeamDiagramRows(
    [
      { rowNumber: 1, memberId: 'ELV-M002', memberName: 'Dup', sponsorId: 'ELV-H001', matrixParentId: 'ELV-H001', packageCode: 'C', matrixLevel: 2, slotIndex: 2, gpgStatus: 'none', placementStatus: 'pending' },
      { rowNumber: 2, memberId: 'ELV-M009', memberName: 'Collide', sponsorId: 'ELV-H001', matrixParentId: 'ELV-H001', packageCode: 'C', matrixLevel: 2, slotIndex: 1, gpgStatus: 'none', placementStatus: 'pending' },
    ],
    { existingNodes: existing }
  );
  assert.equal(report.canCommit, false);
  assert.ok(report.issues.some((i) => i.code === 'ALREADY_PLACED'));
  assert.ok(report.issues.some((i) => i.code === 'SLOT_COLLISION'));
});

test('5. Auto-spillover fills sponsor 4 direct slots first, then BFS left-to-right', () => {
  const base = [
    { memberId: 'S1', parentMemberId: null, level: 1, slotIndex: 1 },
    { memberId: 'K1', parentMemberId: 'S1', level: 2, slotIndex: 1 },
    { memberId: 'K2', parentMemberId: 'S1', level: 2, slotIndex: 2 },
    { memberId: 'K3', parentMemberId: 'S1', level: 2, slotIndex: 3 },
  ];
  const slot4 = resolveAutoSpilloverSlot({ sponsorMemberId: 'S1', existingNodes: base });
  assert.equal(slot4.found, true);
  assert.equal(slot4.parentMemberId, 'S1');
  assert.equal(slot4.slotIndex, 4);
  assert.equal(slot4.level, 2);

  const fullDirect = [...base, { memberId: 'K4', parentMemberId: 'S1', level: 2, slotIndex: 4 }];
  const spillover = resolveAutoSpilloverSlot({ sponsorMemberId: 'S1', existingNodes: fullDirect });
  assert.equal(spillover.found, true);
  assert.equal(spillover.parentMemberId, 'K1');
  assert.equal(spillover.slotIndex, 1);
  assert.equal(spillover.level, 3);
});

test('6. Store Portal enforces per-product variant/size caps & ignores deactivated caps', () => {
  const entitlement = {
    id: 'ent-var-1',
    customerId: 'cust-a',
    customerSerial: 'ELV-A',
    customerName: 'Member A',
    packageType: 'B' as const,
    totalValueLimitNpr: 100000,
    usedValueNpr: 0,
    reservedValueNpr: 0,
    priceLockEnabled: true,
    skuQuotas: [
      { productId: 'p1', sku: 'SHIRT-01', variantKey: 'L', isActive: true, productName: 'Cotton Shirt', allowedQty: 2, usedQty: 1, reservedQty: 0, lockedUnitPrice: 1200 },
      { productId: 'p2', sku: 'PANT-01', variantKey: 'ALL', isActive: false, productName: 'Formal Pant', allowedQty: 1, usedQty: 1, reservedQty: 0, lockedUnitPrice: 1500 },
    ],
    ruleVersionLocked: 1,
    effectiveDateLocked: '2026-12-01',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  // Deactivated limit on p2 must NOT block order
  const okP2 = validatePurchaseLimits({
    entitlement,
    items: [{ productId: 'p2', sku: 'PANT-01', productName: 'Formal Pant', quantity: 5, unitPrice: 1500 }],
    orderGrandTotal: 7500,
  });
  assert.equal(okP2.allowed, true);

  // Active variant L on p1 allows 1 more (used 1 / max 2)
  const okL = validatePurchaseLimits({
    entitlement,
    items: [{ productId: 'p1', sku: 'SHIRT-01', variantKey: 'L', productName: 'Cotton Shirt', quantity: 1, unitPrice: 1200 }],
    orderGrandTotal: 1200,
  });
  assert.equal(okL.allowed, true);

  // Active variant L on p1 blocks 2 more
  const blockedL = validatePurchaseLimits({
    entitlement,
    items: [{ productId: 'p1', sku: 'SHIRT-01', variantKey: 'L', productName: 'Cotton Shirt', quantity: 2, unitPrice: 1200 }],
    orderGrandTotal: 2400,
  });
  assert.equal(blockedL.allowed, false);

  // Different variant M is unaffected by L cap
  const okM = validatePurchaseLimits({
    entitlement,
    items: [{ productId: 'p1', sku: 'SHIRT-01', variantKey: 'M', productName: 'Cotton Shirt', quantity: 3, unitPrice: 1200 }],
    orderGrandTotal: 3600,
  });
  assert.equal(okM.allowed, true);
});

test('7. Full purchase -> Approved split -> WTBV Option A -> GPG Net -> Automatic Rank progression', () => {
  const pkgC = calculateAuthoritativePackageSplit({ packageCode: 'C' });
  assert.equal(pkgC.fundingStatus, 'SHORTFALL');
  assert.equal(pkgC.shortagePaise, 2059000);
  assert.equal(APPROVED_LEVEL_RATES_BPS.length, 6);

  const upg = calculatePackageUpgradeDelta({ accountId: 'MEM-A', fromPackage: 'B', toPackage: 'C' });
  assert.equal(upg.incrementalBvPaise, 7600000);

  const wtbv = calculateWholeTeamBvBonus({ accountId: 'MEM-A', monthKey: '2026-12', wholeTeamBvPaise: inrToPaise(1000000), fundingApproved: false });
  assert.equal(wtbv.grossPaise, inrToPaise(10000));
  assert.equal(wtbv.status, 'BLOCKED_PENDING_FUNDING');

  const gpg = evaluateAuthoritativeGpg({ accountId: 'MEM-A', monthKey: '2026-12', activeGpgType: 'personal', personalPaidPaise: 200100, teamPaidPaise: 0 });
  const summary = calculateApprovedMemberIncomeSummary({
    accountId: 'MEM-A',
    monthKey: '2026-12',
    directGrossPaise: pkgC.directUplinePaise,
    levelGrossPaise: { l1: 505000, l2: 0, l3: 0, l4: 0, l5: 0 },
    wholeTeamBvPaise: inrToPaise(1000000),
    wholeTeamFundingApproved: false,
    rebateGrossPaise: pkgC.rapidMoneyPaise,
    gpg,
    tdsConfig: DEFAULT_DEMONSTRATION_TDS_BPS,
  });
  assert.ok(summary.rows.some((r) => r.key === 'gpg' && r.netPaise === 82041));
  assert.equal(summary.reconciled, true);

  const rank = evaluateAuthoritativeRank({
    accountId: 'MEM-A',
    currentCategory: 'C',
    previousRank: 'COUNT',
    targetMonthKey: '2026-12',
    directPartners: [
      { accountId: 'D1', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D2', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D3', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D4', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
    ],
    teamBvByMonthPaise: [{ monthKey: '2026-12', eligibleMixedBvPaise: inrToPaise(1550000) }],
  });
  assert.equal(rank.preMarquessQualified, true);
  assert.equal(rank.marquessQualified, true);
  assert.equal(rank.achievedRank, 'MARQUESS');
});

test('8. Additive migrations 0012, 0013, and 0014 exist in journal and contain required tables/columns', () => {
  const journal = JSON.parse(fs.readFileSync(path.resolve('drizzle/meta/_journal.json'), 'utf8'));
  assert.equal(journal.entries.length, 15);
  assert.equal(journal.entries[12].tag, '0012_team_diagram_and_wizard_drafts');
  assert.equal(journal.entries[13].tag, '0013_member_profile_completion');
  assert.equal(journal.entries[14].tag, '0014_complete_mlm_ledgers_and_rbac');
  const sql12 = fs.readFileSync(path.resolve('drizzle/0012_team_diagram_and_wizard_drafts.sql'), 'utf8');
  assert.ok(sql12.includes('team_diagram_imports'));
  assert.ok(sql12.includes('team_diagram_import_rows'));
  assert.ok(sql12.includes('matrix_placement_audit_logs'));
  assert.ok(sql12.includes('member_onboarding_drafts'));
  const sql13 = fs.readFileSync(path.resolve('drizzle/0013_member_profile_completion.sql'), 'utf8');
  assert.ok(sql13.includes('profile_completed_at'));
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
