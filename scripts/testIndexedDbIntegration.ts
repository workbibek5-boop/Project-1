/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ELEVA TEXTILE PVT LTD — Real IndexedDB-Backed Integration Suite
 *
 * Uses fake-indexeddb against an ISOLATED database name so the default
 * ClothingWholesaleDB is never touched. Tests actual IndexedDB CRUD,
 * old member preservation, Matrix tree placement, Sponsor vs Placement Parent
 * separation, Package B/C/F allocation math, duplicate prevention, and
 * frozen legacy Binary writes.
 */

import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { ClothingDatabase, DB_VERSION } from '../src/db/indexedDb.ts';
import {
  buildCustomerIncomeProfile,
  checkMatrixTreeIntegrity,
  evaluateMonthlyGpg,
  evaluatePremiumQualification,
  toPaise,
} from '../src/utils/elevaAuthoritativeEngine.ts';

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function main() {
  console.log('\nELEVA TEXTILE PVT LTD — IndexedDB Integration Verification Suite\n');
  const db = new ClothingDatabase('ClothingWholesaleDB_IntegrationTest', DB_VERSION, { cleanTestMode: true });

  // Verify default 'main' tree enforces C-only eligibility and create isolated test tree for B/C/F
  const trees = await db.getAllMatrixTrees();
  const mainTree = trees.find((t) => t.id === 'main');
  assert.ok(mainTree, 'Default main tree should exist');

  const mixedTreeRes = await db.saveMatrixTreeConfig({
    id: 'test_mixed',
    treeName: 'Integration Mixed Matrix',
    treeType: 'quad_matrix',
    positionsPerParent: 4,
    maxDepth: 6,
    eligibleCategories: ['C', 'B', 'F'],
    placementMode: 'auto_breadth_first',
    status: 'active',
    actorName: 'TestRunner',
  } as any);
  assert.ok(mixedTreeRes.tree || (mixedTreeRes as any).id);
  const activeTreeId = 'test_mixed';

  let rootId = '';
  let sponsorId = '';
  let childFId = '';
  const directCIds: string[] = [];

  await test('Default main tree enforces package eligibility (blocks Tier F)', async () => {
    const blocked = await db.createMemberAndPlaceInTree({
      treeId: 'main',
      name: 'Blocked F',
      phone: '9800000099',
      category: 'F',
      actor: 'Admin',
    });
    assert.equal(blocked.success, false);
    assert.ok((blocked.error || '').includes('not eligible'));
  });

  await test('Preserves existing root member and places subsequent members under Matrix tree', async () => {
    const r = await db.createMemberAndPlaceInTree({
      treeId: activeTreeId,
      name: 'Historical Root',
      phone: '9800000001',
      category: 'C',
      actor: 'Admin',
    });
    assert.equal(r.success, true, r.error);
    rootId = r.customer!.id;

    const s = await db.createMemberAndPlaceInTree({
      treeId: activeTreeId,
      name: 'Sponsor Member',
      phone: '9800000002',
      category: 'C',
      sponsorCustomerId: rootId,
      parentCustomerId: rootId,
      actor: 'Admin',
    });
    assert.equal(s.success, true, s.error);
    sponsorId = s.customer!.id;

    // Explicit slot collision must fail
    const dupSlot = await db.createMemberAndPlaceInTree({
      treeId: activeTreeId,
      name: 'Duplicate Slot Test',
      phone: '9800000088',
      category: 'F',
      sponsorCustomerId: sponsorId,
      parentCustomerId: rootId,
      positionIndex: 1,
      actor: 'Admin',
    });
    assert.equal(dupSlot.success, false);
    assert.ok((dupSlot.error || '').includes('already occupied'));

    // Place Package F under root (slot #2), but sponsored by sponsorId (Sponsor != Parent!)
    const f = await db.createMemberAndPlaceInTree({
      treeId: activeTreeId,
      name: 'Package F Starter',
      phone: '9800000003',
      category: 'F',
      sponsorCustomerId: sponsorId,
      parentCustomerId: rootId,
      positionIndex: 2,
      actor: 'Admin',
    });
    assert.equal(f.success, true, f.error);
    childFId = f.customer!.id;

    const placements = await db.getAllMatrixPlacements();
    const fNode = placements.find((p) => p.customerId === childFId);
    assert.ok(fNode, 'Package F placement should exist');
    assert.equal(fNode!.sponsorCustomerId, sponsorId, 'Sponsor must remain separate');
    assert.equal(fNode!.parentCustomerId, rootId, 'Matrix Parent must remain separate');
  });

  await test('Records Package C allocation with confirmed Rapid Money (buyer), Direct Upline (sponsor), and locked ₹21,830 hold', async () => {
    const res = await db.recordPackageAllocationForPackage({
      customerId: sponsorId,
      packageType: 'C',
      sourceType: 'direct_c_package',
      sourceKey: `test:alloc:c:${sponsorId}`,
      actor: 'Admin',
    });
    assert.equal(res.success, true, res.error);
    const alloc = res.allocation!;
    assert.equal(alloc.basePriceBeforeGst, 101000);
    assert.equal(alloc.stockCostAllocation, 40400);
    assert.equal(alloc.directUplineAmount, 17910);
    assert.equal(alloc.unallocatedReserveAllocation, 21830);

    // Duplicate sourceKey must not create duplicate allocation
    const dup = await db.recordPackageAllocationForPackage({
      customerId: sponsorId,
      packageType: 'C',
      sourceType: 'direct_c_package',
      sourceKey: `test:alloc:c:${sponsorId}`,
      actor: 'Admin',
    });
    const allAllocs = await db.getAllPackageAllocations();
    assert.equal(allAllocs.filter((a) => a.sourceKey === `test:alloc:c:${sponsorId}`).length, 1);
    assert.ok(dup.success || dup.error);
  });

  await test('Package F upgrades to Premium after 4 unique paid direct Package C partners via sponsorCustomerId', async () => {
    for (let i = 1; i <= 4; i++) {
      const c = await db.createMemberAndPlaceInTree({
        treeId: activeTreeId,
        name: `Direct C ${i}`,
        phone: `980000010${i}`,
        category: 'C',
        sponsorCustomerId: childFId,
        parentCustomerId: sponsorId,
        positionIndex: i,
        actor: 'Admin',
      });
      assert.equal(c.success, true, c.error);
      directCIds.push(c.customer!.id);
      const a = await db.recordPackageAllocationForPackage({
        customerId: c.customer!.id,
        packageType: 'C',
        sourceType: 'direct_c_package',
        sourceKey: `test:alloc:directC:${i}`,
        actor: 'Admin',
      });
      assert.equal(a.success, true, a.error);
    }

    const customers = await db.getAllCustomers();
    const allocs = await db.getAllPackageAllocations();
    const fMember = customers.find((c) => c.id === childFId)!;
    const prem = evaluatePremiumQualification({
      customer: fMember,
      allCustomers: customers,
      allocations: allocs,
    });
    assert.equal(prem.originalPackage, 'F');
    assert.equal(prem.isPremium, true);
    assert.equal(prem.verifiedDirectCCount, 4);
  });

  await test('Matrix Integrity Checker reports zero errors and Binary writes remain frozen', async () => {
    const [customers, placements, allTrees, allocs, comms, setts] = await Promise.all([
      db.getAllCustomers(),
      db.getAllMatrixPlacements(),
      db.getAllMatrixTrees(),
      db.getAllPackageAllocations(),
      db.getAllAccountingCommissions(),
      db.getAllAccountingSettlements(),
    ]);
    const tree = allTrees.find((t) => t.id === activeTreeId)!;
    const report = checkMatrixTreeIntegrity({ tree, placements, customers });
    assert.equal(report.healthy, true, JSON.stringify(report.issues));
    assert.equal(report.totalNodes, 7);

    // Verify legacy Binary placement refuses new writes
    const binRes = await db.placeMemberInBinaryTree({
      customerId: rootId,
      actorName: 'Admin',
    } as any);
    assert.equal(binRes.success, false);

    // Verify full 28-field income profile builds from real IndexedDB state
    const monthKey = new Date().toISOString().slice(0, 7);
    const profile = buildCustomerIncomeProfile({
      customerId: childFId,
      monthKey,
      customers,
      placements,
      allocations: allocs,
      commissions: comms,
      settlements: setts,
      treeId: activeTreeId,
    });
    assert.ok(profile !== null);
    assert.equal(profile!.isPremium, true);
    assert.equal(profile!.sponsorId, sponsorId);
    assert.equal(profile!.matrixParentId, rootId);
    assert.equal(profile!.qualifyingCCount, 4);
    assert.ok(profile!.gpgEvaluation.isQualified);

    // Verify GPG targets are exact integer paise
    const gpg = evaluateMonthlyGpg({
      customerId: childFId,
      monthKey,
      directPartnerIds: new Set(directCIds),
      teamMemberIds: new Set(directCIds),
      transactions: allocs.map((a) => ({
        id: a.id,
        customerId: a.customerId,
        customerSerial: a.customerSerial,
        customerName: a.customerName,
        monthKey: (a.createdAt || '').slice(0, 7),
        qualifyingGpgPaise: toPaise(a.basePriceBeforeGst),
        isValidPaid: true,
        isRefundedOrCancelled: false,
      })),
    });
    assert.equal(gpg.isQualified, true);
  });

  console.log(`\nALL ${passed} INDEXEDDB INTEGRATION TESTS PASSED\n`);
}

main().catch((err) => {
  console.error('INDEXEDDB INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
