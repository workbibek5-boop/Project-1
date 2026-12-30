/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ClothingDatabase,
  DB_VERSION,
  REQUIRED_STORES,
  BACKUP_COLLECTIONS,
  computeAccountingSummary,
  roundMoney,
  WholesaleCustomer,
} from '../src/db/indexedDb';

interface TestResult {
  testNumber: number;
  name: string;
  status: 'PASS' | 'FAIL';
  details: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function createSeedCustomer(
  db: ClothingDatabase,
  id: string,
  serial: string,
  name: string,
  category: 'C' | 'B' | 'F' = 'C',
  status: 'active' | 'suspended' = 'active'
): Promise<WholesaleCustomer> {
  const now = new Date().toISOString();
  const c: WholesaleCustomer = {
    id,
    name,
    category,
    serialNumber: serial,
    businessName: `${name} Enterprise`,
    phone: '9800000000',
    status,
    approvalStatus: 'approved',
    registrationDate: now,
    createdAt: now,
    updatedAt: now,
  };
  await db.saveCustomer(c);
  return c;
}

async function runAccountingTests() {
  console.log('===================================================================');
  console.log(' COMMISSIONOS — ADMIN ACCOUNTING MODULE VERIFICATION SUITE');
  console.log('===================================================================\n');

  const testDb = new ClothingDatabase(`AccountingModuleTestDB_${Date.now()}`, DB_VERSION);

  // TEST 1: Safe Schema Upgrade & Preservation of All 16 Legacy Stores + 6 Accounting Stores
  try {
    const idb = await testDb.getDb();
    assert(BACKUP_COLLECTIONS.length === 16, 'BACKUP_COLLECTIONS must remain 16');
    for (const storeName of REQUIRED_STORES) {
      assert(idb.objectStoreNames.contains(storeName), `Missing required store: ${storeName}`);
    }
    const accountingStores = [
      'accountingSettings',
      'packageAllocations',
      'matrixPlacements',
      'accountingCommissions',
      'accountingSettlements',
      'accountingAuditLogs',
    ];
    for (const accStore of accountingStores) {
      assert(idb.objectStoreNames.contains(accStore), `Missing accounting store: ${accStore}`);
    }
    results.push({
      testNumber: 1,
      name: 'DB Schema v6 Upgrade Preserves All 16 Existing Stores + 6 Accounting Stores',
      status: 'PASS',
      details: `Verified ${REQUIRED_STORES.length} core stores and ${accountingStores.length} accounting stores.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 1, name: 'DB Schema v6 Upgrade', status: 'FAIL', details: err.message });
  }

  // TEST 2: Approved Accounting Rules Defaults & Settings Validation
  try {
    const defaults = await testDb.getAccountingSettings();
    assert(defaults.cPackagePriceBeforeGst === 101000, 'C Package price must default to ₹101,000');
    assert(defaults.productStockCostAllocation === 30000, 'Stock cost must default to ₹30,000');
    assert(defaults.commissionPoolAllocation === 60000, 'Commission pool must default to ₹60,000');
    assert(defaults.companyProfitAllocation === 11000, 'Company profit must default to ₹11,000');
    assert(defaults.gstPercent === 12, 'GST must default to 12%');
    assert(defaults.rapidMoneyAmount === 20860, 'Rapid Money must default to ₹20,860');
    assert(defaults.govDeductionPercent === 11.11, 'Gov Deduction must default to 11.11%');
    assert(defaults.matrixMaxDirectPositions === 4, 'Matrix direct positions must default to 4');

    // Reject invalid split sum
    const badSplit = await testDb.saveAccountingSettings({
      ...defaults,
      companyProfitAllocation: 99999,
    });
    assert(!badSplit.success, 'Invalid split sum must be rejected');

    // Reject Level 1-8 rates exceeding (Commission Pool - Rapid Money = ₹39,140)
    const badRates = await testDb.saveAccountingSettings({
      ...defaults,
      matrixLevelRates: defaults.matrixLevelRates.map((r) => ({ ...r, amount: 10000 })),
    });
    assert(!badRates.success, 'Level 1-8 rates exceeding ₹39,140 Matrix Pool must be rejected');

    // Configure valid Level 1-8 rates (e.g., L1=5000, L2=3000, L3=2000, total=10000 <= 39140)
    const goodRates = defaults.matrixLevelRates.map((r) => {
      if (r.level === 1) return { ...r, amount: 5000, isActive: true };
      if (r.level === 2) return { ...r, amount: 3000, isActive: true };
      if (r.level === 3) return { ...r, amount: 2000, isActive: true };
      return { ...r, amount: 0, isActive: true };
    });
    const saved = await testDb.saveAccountingSettings({
      ...defaults,
      matrixLevelRates: goodRates,
    });
    assert(saved.success, `Valid settings failed to save: ${saved.error}`);

    results.push({
      testNumber: 2,
      name: 'Approved Accounting Rules & Validation (₹101k Split, 12% GST, ₹20,860 Rapid, 11.11%, L1-L8)',
      status: 'PASS',
      details: 'Default math verified and invalid split/pool over-allocation rejected cleanly.',
    });
  } catch (err: any) {
    results.push({ testNumber: 2, name: 'Approved Accounting Rules', status: 'FAIL', details: err.message });
  }

  // Create test customers reusing WholesaleCustomer store (6 C-tier members + 1 B-tier member)
  const c1 = await createSeedCustomer(testDb, 'c-1', 'C-0001', 'Member One', 'C', 'active');
  const c2 = await createSeedCustomer(testDb, 'c-2', 'C-0002', 'Member Two', 'C', 'active');
  const c3 = await createSeedCustomer(testDb, 'c-3', 'C-0003', 'Member Three', 'C', 'active');
  const c4 = await createSeedCustomer(testDb, 'c-4', 'C-0004', 'Member Four', 'C', 'active');
  const c5 = await createSeedCustomer(testDb, 'c-5', 'C-0005', 'Member Five', 'C', 'active');
  const c6 = await createSeedCustomer(testDb, 'c-6', 'C-0006', 'Member Six', 'C', 'active');
  const c7 = await createSeedCustomer(testDb, 'c-7', 'C-0007', 'Member Seven', 'C', 'active');
  const b1 = await createSeedCustomer(testDb, 'b-1', 'B-0001', 'Tier B Buyer', 'B', 'active');

  // TEST 3: Package Allocation Exact Split + GST + Duplicate/Tier Guards
  let alloc1Id = '';
  let alloc6Id = '';
  let alloc7Id = '';
  try {
    const nonC = await testDb.recordPackageAllocation({
      customerId: b1.id,
      sourceType: 'direct_c_package',
      sourceKey: 'test-b1',
    });
    assert(!nonC.success, 'Non-C customer must not receive C Package allocation');

    const a1 = await testDb.recordPackageAllocation({
      customerId: c1.id,
      sourceType: 'cash_sale',
      saleId: 'sale-101',
      invoiceNumber: 'INV-2026-0101',
    });
    assert(a1.success && Boolean(a1.allocation), `Allocation 1 failed: ${a1.error}`);
    const pkg1 = a1.allocation!;
    alloc1Id = pkg1.id;
    assert(pkg1.basePriceBeforeGst === 101000, 'Base price must be ₹101,000');
    assert(pkg1.gstAmount === 12120, '12% GST on ₹101,000 must be ₹12,120');
    assert(pkg1.grossTotalWithGst === 113120, 'Gross total must be ₹113,120');
    assert(pkg1.stockCostAllocation === 30000, 'Stock cost must be ₹30,000');
    assert(pkg1.commissionPoolAllocation === 60000, 'Pool must be ₹60,000');
    assert(pkg1.companyProfitAllocation === 11000, 'Company profit must be ₹11,000');

    // Duplicate source allocation blocked
    const dupA1 = await testDb.recordPackageAllocation({
      customerId: c1.id,
      sourceType: 'cash_sale',
      saleId: 'sale-101',
      invoiceNumber: 'INV-2026-0101',
    });
    assert(!dupA1.success, 'Duplicate sourceKey package allocation must be blocked');

    results.push({
      testNumber: 3,
      name: 'Package Allocation Split (₹30k/₹60k/₹11k + ₹12,120 GST) & Duplicate/Tier Guard',
      status: 'PASS',
      details: `Allocated ${pkg1.allocationNumber} and blocked duplicate invoice allocation & Tier-B customer.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 3, name: 'Package Allocation Split', status: 'FAIL', details: err.message });
  }

  // TEST 4: Rapid Money Paid Once Only & 100% Exempt from 11.11% Deduction
  try {
    const rm1 = await testDb.issueRapidMoney(c1.id, alloc1Id, 'QA');
    assert(rm1.success && Boolean(rm1.commission), `Rapid Money 1 failed: ${rm1.error}`);
    assert(rm1.commission!.grossAmount === 20860, 'Rapid Money must be ₹20,860');
    assert(rm1.commission!.govDeductionAmount === 0, 'Rapid Money Gov deduction must be ₹0');
    assert(rm1.commission!.netPayableAmount === 20860, 'Rapid Money net must be ₹20,860');
    assert(rm1.commission!.isGovDeductionExempt === true, 'Rapid Money must be exempt');

    // Even if c1 buys a second C Package, Rapid Money MUST NOT be paid twice
    const secondPkg = await testDb.recordPackageAllocation({
      customerId: c1.id,
      sourceType: 'direct_c_package',
      sourceKey: 'c1-second-pkg',
    });
    assert(secondPkg.success && Boolean(secondPkg.allocation), 'Second allocation for c1 should succeed');
    const rmDup = await testDb.issueRapidMoney(c1.id, secondPkg.allocation!.id, 'QA');
    assert(!rmDup.success, 'Second Rapid Money payout for same member must be blocked');

    results.push({
      testNumber: 4,
      name: 'Rapid Money Once-Only Enforcement & 0% Gov Deduction Exemption',
      status: 'PASS',
      details: 'Issued ₹20,860 (₹0 deduction) once to C-0001 and blocked second Rapid Money on repeat C Package.',
    });
  } catch (err: any) {
    results.push({ testNumber: 4, name: 'Rapid Money Rules', status: 'FAIL', details: err.message });
  }

  // TEST 5: Single-Line 4-Wide BFS Spillover Matrix Placement
  try {
    for (const c of [c1, c2, c3, c4, c5, c6, c7]) {
      const p = await testDb.placeMemberInMatrix(c.id, null, 'QA');
      assert(p.success, `Matrix placement failed for ${c.serialNumber}: ${p.error}`);
    }
    const nodes = await testDb.getAllMatrixPlacements();
    assert(nodes.length === 7, `Expected 7 matrix nodes, got ${nodes.length}`);

    const n1 = nodes.find((n) => n.customerId === c1.id)!;
    const n2 = nodes.find((n) => n.customerId === c2.id)!;
    const n6 = nodes.find((n) => n.customerId === c6.id)!;
    const n7 = nodes.find((n) => n.customerId === c7.id)!;

    assert(n1.parentCustomerId === null && n1.depth === 0, 'C-0001 must be Root');
    assert(n1.childCustomerIds.length === 4, 'Root C-0001 must hold exact 4 direct children');
    assert(n6.parentCustomerId === n2.customerId && n6.depth === 2, '6th member must spill over under C-0002 (Depth 2)');
    assert(n7.parentCustomerId === n2.customerId && n7.depth === 2, '7th member must spill over under C-0002 (Depth 2)');

    // Duplicate matrix placement blocked
    const dupNode = await testDb.placeMemberInMatrix(c1.id);
    assert(!dupNode.success, 'Duplicate matrix placement for same customer must be blocked');

    results.push({
      testNumber: 5,
      name: 'Single-Line 4-Wide Matrix BFS Spillover Placement & Duplicate Protection',
      status: 'PASS',
      details: 'C-0001 filled 4 direct positions (#2..#5); #6 & #7 spilled over cleanly under C-0002.',
    });
  } catch (err: any) {
    results.push({ testNumber: 5, name: 'Matrix Spillover Placement', status: 'FAIL', details: err.message });
  }

  // TEST 6: Matrix Level 1-8 Distribution + Missing-Level Pass-Up + 11.11% Gov Deduction
  try {
    // Allocate for C-0006 and distribute (c2 Level 1 = 5000, c1 Level 2 = 3000)
    const a6 = await testDb.recordPackageAllocation({
      customerId: c6.id,
      sourceType: 'direct_c_package',
      sourceKey: 'c6-pkg',
    });
    assert(a6.success && Boolean(a6.allocation), 'c6 allocation failed');
    alloc6Id = a6.allocation!.id;

    const d6 = await testDb.distributeMatrixCommission(alloc6Id, 'QA');
    assert(d6.success && d6.commissions?.length === 2, `Expected 2 matrix lines for depth 2, got ${d6.commissions?.length}`);
    const l1 = d6.commissions!.find((c) => c.matrixLevel === 1)!;
    const l2 = d6.commissions!.find((c) => c.matrixLevel === 2)!;
    assert(l1.recipientCustomerId === c2.id && l1.grossAmount === 5000, 'Level 1 must go to C-0002 (₹5,000)');
    assert(l1.govDeductionAmount === roundMoney(5000 * 0.1111), `L1 Gov Deduction must be ₹555.50, got ${l1.govDeductionAmount}`);
    assert(l1.netPayableAmount === roundMoney(5000 - 555.5), `L1 Net must be ₹4,444.50, got ${l1.netPayableAmount}`);
    assert(l2.recipientCustomerId === c1.id && l2.grossAmount === 3000, 'Level 2 must go to C-0001 (₹3,000)');
    assert(l2.govDeductionAmount === roundMoney(3000 * 0.1111), `L2 Gov Deduction must be ₹333.30`);

    // Duplicate distribution blocked
    const dupD6 = await testDb.distributeMatrixCommission(alloc6Id, 'QA');
    assert(!dupD6.success, 'Duplicate Matrix distribution for same allocation must be blocked');

    // Now suspend C-0002 and distribute for C-0007 -> Level 1 must PASS UPWARD to C-0001!
    await testDb.saveCustomer({ ...c2, status: 'suspended', updatedAt: new Date().toISOString() });
    const a7 = await testDb.recordPackageAllocation({
      customerId: c7.id,
      sourceType: 'direct_c_package',
      sourceKey: 'c7-pkg',
    });
    assert(a7.success && Boolean(a7.allocation), 'c7 allocation failed');
    alloc7Id = a7.allocation!.id;

    const d7 = await testDb.distributeMatrixCommission(alloc7Id, 'QA');
    assert(d7.success, `c7 distribution failed: ${d7.error}`);
    const passedUpL1 = d7.commissions!.find((c) => c.matrixLevel === 1)!;
    assert(
      passedUpL1.recipientCustomerId === c1.id && passedUpL1.passedUpFromCustomerId === c2.id,
      'Missing/suspended Level 1 (C-0002) must pass upward to upper eligible member C-0001'
    );

    results.push({
      testNumber: 6,
      name: 'Matrix Level Distribution, Missing-Level Upper Pass-Up & 11.11% Gov Deduction',
      status: 'PASS',
      details: 'L1 (₹5,000 -> ₹555.50 tax -> ₹4,444.50 net) & suspended slot pass-up to C-0001 verified.',
    });
  } catch (err: any) {
    results.push({ testNumber: 6, name: 'Matrix Distribution & Pass-Up', status: 'FAIL', details: err.message });
  }

  // TEST 7: Operating Expenses, Settlements (Member + Gov Tax), Overpayment Guard & All 15 KPIs
  try {
    // Add real Operating Expense = ₹4,500
    await testDb.saveExpense({
      id: 'exp-qa-1',
      date: new Date().toISOString().slice(0, 10),
      category: 'Shop Rent',
      amount: 4500,
      description: 'QA Office Rent Expense',
      voucherNumber: 'EXP-QA-01',
      paymentMethod: 'cash',
      createdAt: new Date().toISOString(),
    });

    // Reactivate c2 so payable lookup is realistic
    await testDb.saveCustomer({ ...c2, status: 'active', updatedAt: new Date().toISOString() });

    // Settle C-0002 full pending payable (₹4,444.50)
    const settleC2 = await testDb.recordAccountingSettlement({
      targetType: 'member_payable',
      customerId: c2.id,
      amount: 4444.5,
      paymentMethod: 'bank_transfer',
      referenceNumber: 'UTR-C2-001',
      actor: 'QA',
    });
    assert(settleC2.success, `Settlement C2 failed: ${settleC2.error}`);

    // Overpayment blocked
    const overPay = await testDb.recordAccountingSettlement({
      targetType: 'member_payable',
      customerId: c2.id,
      amount: 100,
      paymentMethod: 'cash',
      referenceNumber: 'UTR-C2-OVER',
      actor: 'QA',
    });
    assert(!overPay.success, 'Overpayment beyond pending member balance must be blocked');

    // Duplicate reference/idempotency blocked on Gov Tax remittance
    const taxRemit = await testDb.recordAccountingSettlement({
      targetType: 'gov_deduction_tax',
      amount: 1000,
      paymentMethod: 'tax_challan',
      referenceNumber: 'CHALLAN-2026-01',
      actor: 'QA',
    });
    assert(taxRemit.success, `Gov Tax remittance failed: ${taxRemit.error}`);

    const dupTax = await testDb.recordAccountingSettlement({
      targetType: 'gov_deduction_tax',
      amount: 1000,
      paymentMethod: 'tax_challan',
      referenceNumber: 'CHALLAN-2026-01',
      actor: 'QA',
    });
    assert(!dupTax.success, 'Duplicate Gov Tax settlement reference must be blocked');

    // Compute all 15 Dashboard KPIs and verify exact balances
    const [allocs, comms, setts, exps, custs] = await Promise.all([
      testDb.getAllPackageAllocations(),
      testDb.getAllAccountingCommissions(),
      testDb.getAllAccountingSettlements(),
      testDb.getAllExpenses(),
      testDb.getAllCustomers(),
    ]);

    const summary = computeAccountingSummary({
      allocations: allocs,
      commissions: comms,
      settlements: setts,
      expenses: exps,
      customers: custs,
    });
    const m = summary.metrics;

    // 4 C-Package allocations: a1, secondPkg, a6, a7
    assert(m.totalPackageCount === 4, `Expected 4 packages, got ${m.totalPackageCount}`);
    assert(m.totalPackageSales === 404000, `Expected ₹404,000 sales, got ${m.totalPackageSales}`);
    assert(m.totalGst === 48480, `Expected ₹48,480 GST, got ${m.totalGst}`);
    assert(m.productStockCost === 120000, `Expected ₹120,000 stock cost`);
    assert(m.totalCommissionPool === 240000, `Expected ₹240,000 pool`);
    assert(m.rapidMoneyPaid === 20860, `Expected ₹20,860 Rapid Money`);
    // Matrix commissions: 5000 + 3000 (a6) + 5000 + 3000 (a7) = 16000
    assert(m.grossMatrixCommission === 16000, `Expected ₹16,000 Gross Matrix, got ${m.grossMatrixCommission}`);
    assert(m.remainingCommissionPool === 240000 - 20860 - 16000, `Remaining pool mismatch: ${m.remainingCommissionPool}`);
    // 11.11% of 16000 = 1777.60
    assert(m.totalGovDeduction === 1777.6, `Expected ₹1,777.60 Gov Deduction, got ${m.totalGovDeduction}`);
    // Pending Gov Tax Payable = 1777.60 - 1000 remitted = 777.60
    assert(m.govTaxPayable === 777.6, `Expected ₹777.60 Gov Tax Payable, got ${m.govTaxPayable}`);
    // Member Net Payable = 20860 + (16000 - 1777.60) = 35082.40
    assert(m.memberNetPayable === 35082.4, `Expected ₹35,082.40 Member Net Payable, got ${m.memberNetPayable}`);
    // Company Profit Allocation = 4 * 11000 = 44000; Expenses = 4500; Actual Net Profit = 39500
    assert(m.companyProfitAllocation === 44000, `Expected ₹44,000 Profit Allocation`);
    assert(m.operatingExpenses === 4500, `Expected ₹4,500 Operating Expenses`);
    assert(m.actualNetProfit === 39500, `Expected ₹39,500 Actual Net Profit, got ${m.actualNetProfit}`);
    // Completed Payments = 4444.50 + 1000 = 5444.50
    assert(m.completedPayments === 5444.5, `Expected ₹5,444.50 Completed Payments, got ${m.completedPayments}`);
    // Pending Payments = (35082.40 - 4444.50) + 777.60 = 31415.50
    assert(m.pendingPayments === 31415.5, `Expected ₹31,415.50 Pending Payments, got ${m.pendingPayments}`);

    results.push({
      testNumber: 7,
      name: 'All 15 Accounting Dashboard KPIs, Expenses->Net Profit & Settlement Guards',
      status: 'PASS',
      details: 'All 15 KPI formulas, member/tax settlements, overpayment guard, and duplicate ref guard passed.',
    });
  } catch (err: any) {
    results.push({ testNumber: 7, name: '15 KPIs & Settlement Guards', status: 'FAIL', details: err.message });
  }

  // TEST 8: Static UI Verification (13 Required Sections, AdminPortalWorkspace integration, No Browser Popups)
  try {
    const adminWs = readFileSync(resolve('src/components/admin/AdminPortalWorkspace.tsx'), 'utf8');
    const accWs = readFileSync(resolve('src/components/admin/accounting/AccountingWorkspace.tsx'), 'utf8');
    const coreViews = readFileSync(resolve('src/components/admin/accounting/AccountingCoreViews.tsx'), 'utf8');
    const ledgerViews = readFileSync(resolve('src/components/admin/accounting/AccountingLedgerViews.tsx'), 'utf8');

    assert(adminWs.includes("id: 'accounting', label: 'Accounting'"), 'AdminPortalWorkspace must include Accounting nav item');
    assert(adminWs.includes('<AccountingWorkspace'), 'AdminPortalWorkspace must mount AccountingWorkspace');

    const requiredSectionLabels = [
      'Accounting Dashboard',
      'Package Allocation',
      'Commission Pool',
      'Rapid Money',
      'Matrix Commission',
      'Government Deduction (11.11%)',
      'Member Payables',
      'Government Tax Payable',
      'Company Profit',
      'Operating Expenses',
      'Payment & Settlement',
      'Accounting Reports',
      'Accounting Settings',
    ];
    for (const label of requiredSectionLabels) {
      assert(accWs.includes(label), `AccountingWorkspace missing required section: ${label}`);
    }

    const combinedUi = accWs + coreViews + ledgerViews;
    assert(
      !/window\.(alert|confirm|prompt|open)\(/.test(combinedUi),
      'Accounting UI must never use window.alert/confirm/prompt/open'
    );

    results.push({
      testNumber: 8,
      name: 'Admin Sidebar Integration & All 13 Accounting Sections Verified',
      status: 'PASS',
      details: `Verified all ${requiredSectionLabels.length} sections wired cleanly in AdminPortalWorkspace.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 8, name: 'Static UI & Navigation Check', status: 'FAIL', details: err.message });
  }

  await testDb.close();

  console.log('\nTEST RESULTS:');
  let passed = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'PASS') passed++;
    else failed++;
    console.log(`[${r.status}] #${r.testNumber}: ${r.name}`);
    console.log(`       ${r.details}`);
  }
  console.log(`\nSummary: ${passed} Passed, ${failed} Failed (Total ${results.length})`);
  if (failed > 0) process.exit(1);
}

runAccountingTests().catch((err) => {
  console.error('Fatal suite error:', err);
  process.exit(1);
});
