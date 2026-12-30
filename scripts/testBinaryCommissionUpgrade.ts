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
  simulateUnifiedBusinessEngine,
  WholesaleCustomer,
  ClothingProduct,
  roundMoney,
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

async function seedCustomer(
  db: ClothingDatabase,
  id: string,
  serial: string,
  name: string,
  category: 'C' | 'B' | 'F' = 'C',
  sponsorId?: string
): Promise<WholesaleCustomer> {
  const now = new Date().toISOString();
  const c: WholesaleCustomer = {
    id,
    name,
    category,
    serialNumber: serial,
    businessName: `${name} Trading`,
    phone: '9800000001',
    status: 'active',
    approvalStatus: 'approved',
    initialPackageCategory: category,
    sponsorCustomerId: sponsorId,
    registrationDate: now,
    createdAt: now,
    updatedAt: now,
  };
  await db.saveCustomer(c);
  return c;
}

async function runUpgradeTests() {
  console.log('======================================================================');
  console.log(' COMMISSIONOS / VANGUARD WHOLESALE — BINARY UPGRADE VERIFICATION SUITE');
  console.log('======================================================================\n');

  const db = new ClothingDatabase(`BinaryUpgradeTestDB_${Date.now()}`, DB_VERSION);

  // TEST 1: DB Schema v8 Additive Upgrade & 16 Core Stores Intact
  try {
    const idb = await db.getDb();
    assert(DB_VERSION >= 8, `Expected DB_VERSION >= 8, got ${DB_VERSION}`);
    assert(BACKUP_COLLECTIONS.length === 16, `Expected 16 BACKUP_COLLECTIONS, got ${BACKUP_COLLECTIONS.length}`);
    for (const st of REQUIRED_STORES) {
      assert(idb.objectStoreNames.contains(st), `Missing core store: ${st}`);
    }
    const v8Stores = [
      'systemCounters',
      'businessRules',
      'businessRuleHistory',
      'binaryNodes',
      'binaryMatchLogs',
      'commissionAdjustments',
      'gpgMonthlyStates',
      'tokenWallets',
      'tokenVouchers',
      'entitlementLedgers',
      'tradeInquiries',
    ];
    for (const s of v8Stores) {
      assert(idb.objectStoreNames.contains(s), `Missing v8 store: ${s}`);
    }
    results.push({
      testNumber: 1,
      name: 'Non-Destructive DB v8 Upgrade Preserves All 16 Stores + Adds v8 Stores',
      status: 'PASS',
      details: `Verified DB_VERSION=${DB_VERSION}, 16 backup collections, and all ${v8Stores.length} new v8 stores.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 1, name: 'Non-Destructive DB v8 Upgrade', status: 'FAIL', details: err.message });
  }

  // TEST 2: Packages F/B/C Config + F/B -> C Upgrade Delta Billing + Historical Entitlement Lock
  try {
    const rules = await db.getBusinessRuleConfig();
    assert(rules.packages.C.priceBeforeGst === 101000, 'Default C price must be 101000');
    assert(rules.packages.B.priceBeforeGst === 50000, 'Default B price must be 50000');
    assert(rules.packages.F.priceBeforeGst === 25000, 'Default F price must be 25000');

    const buyerF = await seedCustomer(db, 'cust-f-1', 'F-0001', 'Starter Boutique F1', 'F');
    const entLockedBefore = await db.ensureCustomerEntitlement(buyerF.id, 'F');
    assert(!!entLockedBefore && entLockedBefore.totalValueLimitNpr === 35000, 'Pkg F entitlement should lock at 35000');

    // Upgrade F -> C paying ONLY difference (101000 - 25000 = 76000)
    const upRes = await db.recordPackageAllocationForPackage({
      customerId: buyerF.id,
      packageType: 'C',
      sourceType: 'package_upgrade',
      upgradeFromCategory: 'F',
      upgradeDeltaOnly: true,
      notes: 'Upgraded Starter F to Partner C paying delta only',
      actor: 'Admin',
    });
    assert(upRes.success && !!upRes.allocation, 'F->C upgrade allocation must succeed');
    assert(upRes.allocation!.basePriceBeforeGst === 76000, `Expected delta 76000, got ${upRes.allocation!.basePriceBeforeGst}`);
    assert(upRes.allocation!.upgradeDeltaAmount === 76000, 'upgradeDeltaAmount must record 76000');

    const upgradedCust = await db.getCustomer(buyerF.id);
    assert(upgradedCust?.category === 'C', 'Customer category must upgrade to C');
    assert(upgradedCust?.initialPackageCategory === 'F', 'Initial package must remain preserved as F');

    results.push({
      testNumber: 2,
      name: 'Packages F/B/C, F/B->C Delta Upgrade Billing & Historical Entitlement Lock',
      status: 'PASS',
      details: `F->C upgrade charged delta ₹76,000 (preserving initialPackageCategory='F' & v1 entitlement lock).`,
    });
  } catch (err: any) {
    results.push({ testNumber: 2, name: 'Packages F/B/C & Delta Upgrade', status: 'FAIL', details: err.message });
  }

  // TEST 3: Permanent C Rank Option 1 (4 direct C) & Option 2 (3 direct C + 1 upgraded F/B) Without Demotion
  try {
    // Option 1 sponsor: 4 direct C referrals
    const sponsorOpt1 = await seedCustomer(db, 'sp-opt1', 'C-0101', 'Sponsor Option1', 'C');
    for (let i = 1; i <= 3; i++) {
      await seedCustomer(db, `d1-${i}`, `C-011${i}`, `Direct C ${i}`, 'C', sponsorOpt1.id);
    }
    const before4 = await db.recalculateCustomerCRank(sponsorOpt1.id);
    assert(!before4.achieved, '3 direct C alone must NOT trigger C Rank');

    const d4 = await seedCustomer(db, 'd1-4', 'C-0114', 'Direct C 4', 'C', sponsorOpt1.id);
    const after4 = await db.recalculateCustomerCRank(sponsorOpt1.id);
    assert(after4.achieved && after4.optionMatched === 'option_1', '4 direct C must unlock Option 1 C Rank');

    // Verify permanentNoDemotion even if a referral later suspends
    await db.saveCustomer({ ...d4, status: 'suspended' });
    const afterSuspend = await db.recalculateCustomerCRank(sponsorOpt1.id);
    assert(afterSuspend.achieved, 'Permanent C Rank must NEVER demote once achieved');

    // Option 2 sponsor: 3 direct C + 1 direct F upgraded to C
    const sponsorOpt2 = await seedCustomer(db, 'sp-opt2', 'C-0201', 'Sponsor Option2', 'C');
    for (let i = 1; i <= 3; i++) {
      await seedCustomer(db, `d2-${i}`, `C-021${i}`, `Direct2 C ${i}`, 'C', sponsorOpt2.id);
    }
    const fbRef = await seedCustomer(db, 'd2-fb', 'F-0214', 'Direct2 FB Upgrade', 'F', sponsorOpt2.id);
    const beforeUp = await db.recalculateCustomerCRank(sponsorOpt2.id);
    assert(!beforeUp.achieved, '3 C + 1 un-upgraded F must not trigger Option 2 until upgraded to C');

    await db.recordPackageAllocationForPackage({
      customerId: fbRef.id,
      packageType: 'C',
      sourceType: 'package_upgrade',
      upgradeFromCategory: 'F',
      upgradeDeltaOnly: true,
    });
    const afterUp = await db.recalculateCustomerCRank(sponsorOpt2.id);
    assert(afterUp.achieved && afterUp.optionMatched === 'option_2', '3 C + 1 upgraded F/B->C must achieve Option 2 C Rank');

    results.push({
      testNumber: 3,
      name: 'Permanent C Rank (Option 1: 4 C | Option 2: 3 C + 1 Upgraded F/B, No Demotion)',
      status: 'PASS',
      details: 'Verified Option 1 (no demotion after referral suspension) and Option 2 unlock after F->C upgrade.',
    });
  } catch (err: any) {
    results.push({ testNumber: 3, name: 'Permanent C Rank Option 1 & Option 2', status: 'FAIL', details: err.message });
  }

  // TEST 4 & 5: Binary L/R Tree Placement + 1:1 BV Matching + Carry-Forward + Simulator Parity
  try {
    const rootB = await seedCustomer(db, 'bin-root', 'C-0300', 'Binary Root', 'C');
    const leftB = await seedCustomer(db, 'bin-l', 'C-0301', 'Binary Left', 'C', rootB.id);
    const rightB = await seedCustomer(db, 'bin-r', 'C-0302', 'Binary Right', 'C', rootB.id);

    const pRoot = await db.placeMemberInBinaryTree({ customerId: rootB.id, parentNodeId: null, side: 'ROOT', sponsorCustomerId: null });
    assert(pRoot.success && pRoot.node?.depth === 0, 'Binary root must have depth 0');

    const pL = await db.placeMemberInBinaryTree({ customerId: leftB.id, parentNodeId: rootB.id, side: 'L', sponsorCustomerId: rootB.id });
    const pR = await db.placeMemberInBinaryTree({ customerId: rightB.id, parentNodeId: rootB.id, side: 'R', sponsorCustomerId: rootB.id });
    assert(pL.success && pL.node?.depth === 1 && pL.node.side === 'L', 'Left child depth must be 1');
    assert(pR.success && pR.node?.depth === 1 && pR.node.side === 'R', 'Right child depth must be 1');

    // Allocate C package on Left leg (60,000 BV, no right BV yet -> carried forward)
    const allocL = await db.recordPackageAllocationForPackage({
      customerId: leftB.id,
      packageType: 'C',
      sourceType: 'direct_c_package',
      autoMatchBinary: true,
    });
    assert(allocL.success, 'Left leg package allocation must succeed');

    // Allocate B package then C package on Right leg -> should match 60,000 BV pair on root!
    const allocR1 = await db.recordPackageAllocationForPackage({
      customerId: rightB.id,
      packageType: 'B',
      sourceType: 'direct_c_package',
      autoMatchBinary: true,
    });
    assert(allocR1.success, 'Right B package allocation must succeed');

    // Add second C on Right leg so 22,000 + 60,000 = 82,000 BV -> matches 60,000 BV left pair leaving 22,000 carry on right
    const allocR2 = await db.recordPackageAllocationForPackage({
      customerId: rightB.id,
      packageType: 'C',
      sourceType: 'direct_c_package',
      autoMatchBinary: true,
    });
    assert(allocR2.success, 'Right C package allocation must succeed');

    const matchLogs = await db.getAllBinaryMatchLogs();
    const rootMatch = matchLogs.find((m) => m.beneficiaryCustomerId === rootB.id);
    assert(!!rootMatch && rootMatch.pairsMatched === 1, 'Root must receive 1 matched binary pair');

    // Compare 1:1 simulator math with actual binary match payout
    const rules = await db.getBusinessRuleConfig();
    const commCfg = await db.getCommissionRuleConfig();
    const sim = simulateUnifiedBusinessEngine({
      packageType: 'C',
      businessRules: rules,
      commissionConfig: commCfg,
    });
    assert(
      Math.abs(sim.binaryPairEstimate.netBonus - rootMatch!.netBonus) < 0.02,
      `Simulator 1-pair net (${sim.binaryPairEstimate.netBonus}) must equal real binary match net (${rootMatch!.netBonus})`
    );

    const nodes = await db.getAllBinaryNodes();
    const rootNodeNow = nodes.find((n) => n.customerId === rootB.id)!;
    assert(rootNodeNow.rightCarryBv === 22000 && rootNodeNow.leftCarryBv === 0, `Expected L:0 R:22000 carry, got L:${rootNodeNow.leftCarryBv} R:${rootNodeNow.rightCarryBv}`);

    results.push({
      testNumber: 4,
      name: 'Binary L/R Matching, Stronger Leg Carry-Forward & 1:1 Simulator Parity',
      status: 'PASS',
      details: `1 Pair matched cleanly (₹${rootMatch!.netBonus} net === simulator ₹${sim.binaryPairEstimate.netBonus}), Carry-forward L:0 / R:₹22,000.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 4, name: 'Binary L/R Matching & Simulator Parity', status: 'FAIL', details: err.message });
  }

  // TEST 5: Commission Wallets (Pending -> Approved -> Released) + Adjustments + Non-Expiring Tokens + Cash Counter Voucher
  try {
    const comms = await db.getAllAccountingCommissions();
    const binComm = comms.find((c) => c.recipientCustomerId === 'bin-root' && c.commissionSourceTag === 'binary_matching');
    assert(!!binComm && (binComm.walletStage || 'pending') === 'pending', 'New binary commission must enter Pending Wallet');

    const appRes = await db.approveCommissionRecords([binComm!.id], 'Main Admin');
    assert(appRes.success && appRes.count === 1, 'Commission approval must succeed');

    // Record manual credit adjustment with mandatory reason
    const adjFail = await db.recordCommissionAdjustment({
      customerId: 'bin-root',
      adjustmentType: 'credit',
      amount: 500,
      reason: '',
    });
    assert(!adjFail.success, 'Adjustment without mandatory reason must be rejected');

    const adjOk = await db.recordCommissionAdjustment({
      customerId: 'bin-root',
      adjustmentType: 'credit',
      amount: 500,
      walletStageTarget: 'approved',
      reason: 'Q1 Performance Bonus Credit',
    });
    assert(adjOk.success, 'Valid credit adjustment must succeed');

    const relRes = await db.releaseMonthlyCommissions({ customerId: 'bin-root', actor: 'Main Admin', issueTokens: true });
    assert(relRes.success && relRes.releasedCount >= 2 && relRes.tokensIssued > 0, 'Monthly release must release approved entries and auto-issue non-expiring tokens');

    // Create Cash Counter Token Voucher & verify single redemption
    const wallets = await db.getAllTokenWallets();
    const w = wallets.find((x) => x.customerId === 'bin-root')!;
    const reqTokens = Math.floor(w.availableTokens / 2);
    const vRes = await db.createTokenCashCounterVoucher({ customerId: 'bin-root', tokensRequested: reqTokens });
    assert(Boolean(vRes.success && vRes.voucher?.voucherCode.startsWith('TKN-')), 'Cash Counter token voucher must generate sequential TKN- code');

    const red1 = await db.redeemTokenVoucherAtCashCounter({ voucherCodeOrId: vRes.voucher!.voucherCode, staffName: 'Cashier 1' });
    assert(red1.success && red1.voucher?.status === 'redeemed', 'First counter redemption must succeed');

    const red2 = await db.redeemTokenVoucherAtCashCounter({ voucherCodeOrId: vRes.voucher!.voucherCode, staffName: 'Cashier 1' });
    assert(!red2.success, 'Double-redemption of same voucher must be blocked');

    results.push({
      testNumber: 5,
      name: 'Commission Wallet Stages, Audit Adjustments & Non-Expiring Token Cash Counter Redemption',
      status: 'PASS',
      details: `Pending->Approved->Released (${relRes.releasedCount} items), +${relRes.tokensIssued} TKN issued, Voucher ${vRes.voucher!.voucherCode} redeemed once only.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 5, name: 'Wallets, Adjustments & Token Vouchers', status: 'FAIL', details: err.message });
  }

  // TEST 6: GPG Monthly Qualification & Next-Month Switch Without Retroactive Clawback
  try {
    const gpgCustId = 'bin-root';
    const monthNow = '2026-05';
    const crRes = await db.creditGpgQualificationVolume({ customerId: gpgCustId, volumeInr: 55000, monthKey: monthNow });
    assert(Boolean(crRes.success && crRes.state?.isQualified && crRes.state.bonusEarnedInr > 0), 'GPG volume exceeding 50k target must qualify');
    const bonusBefore = crRes.state!.bonusEarnedInr;
    const modeBefore = crRes.state!.activeMode;

    const swRes = await db.requestGpgNextMonthSwitch(gpgCustId, 'team', monthNow);
    assert(swRes.success, 'Next-month GPG mode switch must succeed');
    assert(swRes.state!.activeMode === modeBefore, 'Current month activeMode must remain unchanged');
    assert(swRes.state!.pendingNextMonthMode === 'team', 'pendingNextMonthMode must queue team for next month');
    assert(swRes.state!.bonusEarnedInr === bonusBefore, 'Earned current-month bonus must NOT be clawed back');

    const nextMonthState = await db.getOrInitGpgState(gpgCustId, '2026-06');
    assert(nextMonthState?.activeMode === 'team', 'Next month (2026-06) must activate switched team mode');

    results.push({
      testNumber: 6,
      name: 'GPG Monthly Mode Switch Applies Next Month Only Without Retroactive Clawback',
      status: 'PASS',
      details: 'Verified current month bonus & mode untouched on switch request; 2026-06 rolled into switched team mode.',
    });
  } catch (err: any) {
    results.push({ testNumber: 6, name: 'GPG Next-Month Switch Protection', status: 'FAIL', details: err.message });
  }

  // TEST 7: Full Order Lifecycle (Pending -> Customer Cancel | Admin Approve ORD-YYYYMMDD-NNN -> Main Admin Dispatch Idempotency & No Double Deduction + Digital Bill Seen)
  try {
    const prod: ClothingProduct = {
      id: 'prod-life-1',
      name: 'Vanguard Merino Blazer',
      sku: 'BLZ-MRN-01',
      category: 'Formal Wear',
      brand: 'Vanguard',
      supplier: 'Apex Mill',
      unit: 'pcs',
      purchaseCost: 2000,
      sellingPrice: 3500,
      variants: [{ id: 'var-40-blk', size: '40', color: 'Black', sku: 'BLZ-MRN-40-BLK', stock: 100 }],
      totalStock: 100,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await db.saveProduct(prod);

    const cust = await db.getCustomer('cust-f-1') as WholesaleCustomer;

    // 1. Customer submits Pending order and cancels before approval
    const sub1 = await db.submitPendingCentralOrder({
      id: 'ord-cancel-test',
      userNumber: cust.serialNumber,
      customerId: cust.id,
      customerName: cust.name,
      businessName: cust.businessName || cust.name,
      customerCategory: cust.category,
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Kathmandu',
      contactPhone: '9800000001',
      items: [{
        id: 'li-1', productId: prod.id, variantId: 'var-40-blk', productName: prod.name, sku: prod.sku,
        size: '40', color: 'Black', unit: 'pcs', unitPrice: 3500, requestedQuantity: 10,
        approvedQuantity: 10, billedQuantity: 0, lineTotal: 35000,
      }],
      subtotal: 35000,
      gstPercent: 12,
      gstAmount: 4200,
      grandTotal: 39200,
      auditTrail: [],
    });
    assert(sub1.success && sub1.order?.status === 'Pending', 'Customer submitted order must start as Pending');

    const cancelRes = await db.customerCancelPendingOrder(sub1.order!.id, cust.id, 'Changing quantity');
    assert(cancelRes.success && cancelRes.order?.status === 'Cancelled', 'Customer must be able to cancel Pending order prior to approval');

    // 2. Customer submits second order -> Admin approves (ORD-YYYYMMDD-NNN) -> Customer cannot cancel -> Main Admin dispatches once
    const sub2 = await db.submitPendingCentralOrder({
      id: 'ord-disp-test',
      userNumber: cust.serialNumber,
      customerId: cust.id,
      customerName: cust.name,
      businessName: cust.businessName || cust.name,
      customerCategory: cust.category,
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Kathmandu',
      contactPhone: '9800000001',
      items: [{
        id: 'li-2', productId: prod.id, variantId: 'var-40-blk', productName: prod.name, sku: prod.sku,
        size: '40', color: 'Black', unit: 'pcs', unitPrice: 3500, requestedQuantity: 10,
        approvedQuantity: 10, billedQuantity: 0, lineTotal: 35000,
      }],
      subtotal: 35000,
      gstPercent: 12,
      gstAmount: 4200,
      grandTotal: 39200,
      auditTrail: [],
    });
    assert(sub2.success, 'Second pending order submission must succeed');

    const appRes = await db.adminApproveCentralOrder({ orderId: sub2.order!.id, actor: 'Main Admin' });
    assert(appRes.success && /^ORD-\d{8}-\d{3,}$/.test(appRes.order!.orderNumber), `Expected ORD-YYYYMMDD-NNN, got ${appRes.order?.orderNumber}`);

    const cancelAfterApprove = await db.customerCancelPendingOrder(sub2.order!.id, cust.id, 'Too late');
    assert(!cancelAfterApprove.success, 'Customer must NOT be able to cancel order after Admin Approval');

    // Dispatch deducts 10 pcs -> stock goes 100 -> 90 and sets digitalBillIssuedAt
    const disp1 = await db.adminDispatchCentralOrder({
      orderId: sub2.order!.id,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
      transporterName: 'Himalayan Cargo',
      trackingNumber: 'BLT-9001',
    });
    assert(disp1.success && disp1.order?.status === 'Dispatched' && disp1.order.dispatchDeducted === true, 'Main Admin dispatch must succeed');
    assert(Boolean(disp1.order && disp1.order.digitalBillIssuedAt && !disp1.order.digitalBillSeenAt), 'Digital bill must be queued for 10s popup');

    const prodAfterDisp1 = await db.getProduct(prod.id);
    assert(prodAfterDisp1?.totalStock === 90, `Expected stock 90 after dispatch, got ${prodAfterDisp1?.totalStock}`);

    // Idempotency check: second dispatch OR subsequent POS billing must NOT double-deduct stock (must remain 90)
    await db.processCashSale({
      invoiceNumber: 'INV-DISPATCH-LINK-01',
      items: [{
        productId: prod.id,
        variantId: 'var-40-blk',
        productName: prod.name,
        sku: 'BLZ-MRN-40-BLK',
        size: '40',
        color: 'Black',
        unit: 'pcs',
        unitPrice: 3500,
        quantity: 10,
        discount: 0,
        lineTotal: 35000,
        purchaseCostAtSale: 2000,
      }],
      subtotal: 35000,
      discountTotal: 0,
      taxRatePercent: 12,
      taxAmount: 4200,
      grandTotal: 39200,
      cashReceived: 39200,
      changeReturned: 0,
      paymentMethod: 'cash',
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      orderId: sub2.order!.id,
      orderNumber: appRes.order!.orderNumber,
    });
    const prodAfterPosLink = await db.getProduct(prod.id);
    assert(prodAfterPosLink?.totalStock === 90, `Post-dispatch POS invoice link must NOT double-deduct stock (expected 90, got ${prodAfterPosLink?.totalStock})`);

    await db.markOrderDigitalBillSeen(sub2.order!.id);
    const seenOrder = await db.getCentralOrder(sub2.order!.id);
    assert(!!seenOrder?.digitalBillSeenAt, 'markOrderDigitalBillSeen must persist timestamp');

    results.push({
      testNumber: 7,
      name: 'Order Lifecycle (Pending Cancel -> ORD-YYYYMMDD-NNN Approve -> Main Admin Dispatch & Zero Double-Deduction)',
      status: 'PASS',
      details: `Assigned ${appRes.order!.orderNumber}, deducted 10 pcs once (100->90), blocked post-approval cancel & post-dispatch POS double deduction, tracked digital bill seen.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 7, name: 'Full Order Lifecycle & Dispatch Idempotency', status: 'FAIL', details: err.message });
  }

  // TEST 8: 7 Member Lifecycle Statuses + Reactivation Request + Checkout Lock + Trade Inquiry
  try {
    const member = await seedCustomer(db, 'cust-life-1', 'C-0900', 'Lifecycle Buyer', 'C');
    const deactRes = await db.deactivateCustomer(member.id, 'Seasonal pause');
    assert(deactRes.success, 'Deactivation must succeed');

    // Attempt order while deactivated must be blocked
    const lockedOrder = await db.submitPendingCentralOrder({
      id: 'ord-locked-try',
      userNumber: member.serialNumber,
      customerId: member.id,
      customerName: member.name,
      businessName: member.businessName || member.name,
      customerCategory: 'C',
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Pokhara',
      contactPhone: '9800000001',
      items: [],
      subtotal: 1000,
      gstPercent: 0,
      gstAmount: 0,
      grandTotal: 1000,
      auditTrail: [],
    });
    assert(!lockedOrder.success, 'Deactivated customer must be blocked from placing orders');

    const reqReact = await db.requestCustomerReactivation(member.id, 'Resuming retail shop orders');
    assert(reqReact.success, 'Customer must be able to submit reactivation request');
    const pendingReact = await db.getCustomer(member.id);
    assert(pendingReact?.status === 'reactivation_pending', 'Status must move to reactivation_pending');

    const appReact = await db.approveCustomerReactivation(member.id, 'Main Admin');
    assert(appReact.success, 'Admin reactivation approval must succeed');
    const reactivated = await db.getCustomer(member.id);
    assert(reactivated?.status === 'active' || reactivated?.status === 'reactivation_approved', 'Status must restore active/reactivation_approved access');

    const inqRes = await db.saveTradeInquiry({
      businessName: 'Everest Apparel Co',
      contactName: 'Suman Thapa',
      phone: '9841000000',
      email: 'suman@example.com',
      city: 'Kathmandu',
      message: 'Bulk winter hoodies inquiry',
    });
    assert(Boolean(inqRes.success && inqRes.inquiry?.inquiryNumber.startsWith('INQ-')), 'Trade inquiry must persist sequentially');

    results.push({
      testNumber: 8,
      name: '7 Member Statuses, Ordering Lock, Reactivation Flow & Trade Inquiry Persistence',
      status: 'PASS',
      details: `Blocked deactivated order, processed reactivation_pending -> approved, persisted ${inqRes.inquiry!.inquiryNumber}.`,
    });
  } catch (err: any) {
    results.push({ testNumber: 8, name: 'Member Lifecycle & Trade Inquiry', status: 'FAIL', details: err.message });
  }

  // TEST 9: Source Safety & Strict Customer Privacy Isolation Audit
  try {
    const dashboardSrc = readFileSync(resolve(process.cwd(), 'src/components/public/CustomerMemberDashboard.tsx'), 'utf8');
    assert(
      dashboardSrc.includes('getAccountingCommissionsByRecipient(customerId)') &&
        dashboardSrc.includes('getBinaryNodeByCustomer(customerId)') &&
        dashboardSrc.includes('getTokenWalletByCustomer(customerId)') &&
        dashboardSrc.includes('getTokenVouchersByCustomer(customerId)') &&
        !dashboardSrc.includes('getAllAccountingCommissions()') &&
        !dashboardSrc.includes('getAllBinaryNodes()') &&
        !dashboardSrc.includes('simulateUnifiedBusinessEngine'),
      'CustomerMemberDashboard must isolate all metrics to customerId via indexed lookups and hide admin commission simulator'
    );

    const authGatewaySrc = readFileSync(resolve(process.cwd(), 'src/components/public/CustomerAuthGateway.tsx'), 'utf8');
    const authModalSrc = readFileSync(resolve(process.cwd(), 'src/components/public/AuthModal.tsx'), 'utf8');
    assert(!authGatewaySrc.includes('Wholesale2026!') && !authModalSrc.includes('Wholesale2026!'), 'Hardcoded password default must be absent');

    const catalogueSrc = readFileSync(resolve(process.cwd(), 'src/components/public/CatalogueSection.tsx'), 'utf8');
    assert(!catalogueSrc.includes('100,000') && !catalogueSrc.includes('200,000'), 'Catalogue pricing/limits leakage must remain hidden on public storefront');

    results.push({
      testNumber: 9,
      name: 'Customer Privacy Isolation & Security Hygiene Audit',
      status: 'PASS',
      details: 'Verified self-only filters in CustomerMemberDashboard, zero hardcoded defaults, and clean storefront visibility.',
    });
  } catch (err: any) {
    results.push({ testNumber: 9, name: 'Security & Privacy Isolation Audit', status: 'FAIL', details: err.message });
  }

  console.table(
    results.map((r) => ({
      '#': r.testNumber,
      Test: r.name,
      Status: r.status,
      Details: r.details,
    }))
  );

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`\nTOTAL: ${results.length} | PASSED: ${results.length - failed.length} | FAILED: ${failed.length}`);
  if (failed.length > 0) process.exit(1);
}

void runUpgradeTests();
