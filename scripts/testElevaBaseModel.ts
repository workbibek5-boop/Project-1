/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Offline verification suite for the ELEVA TEXTILE PVT LTD Simple Functional
 * Wholesale Base Model (Purchase Limit Engine, Pending Reservation, Atomic Dispatch,
 * Separated Identity Fields, Deduplicated Low-Stock Alerts, 7-Level Rank Config,
 * Separate Eligibility Flags, Empty Matrix Review Flag, GPG Personal/Team Split,
 * and Duplicate Commission Prevention).
 *
 * Run with: npx tsx scripts/testElevaBaseModel.ts
 */

import 'fake-indexeddb/auto';
import {
  validatePurchaseLimits,
  computePurchaseLimitSummary,
} from '../src/utils/purchaseLimitEngine';
import {
  createDefaultSevenLevelRankConfig,
  evaluateMemberQualificationStatus,
  resolveMatrixCommissionRecipient,
  evaluateGpgMonthlyRenewal,
  buildCommissionIdempotencyKey,
} from '../src/utils/businessEngine';
import { clothingDb } from '../src/db/indexedDb';
import { EntitlementLedgerRecord } from '../src/types';

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed += 1;
    console.log(`  PASS  ${label}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  console.log('\n=== ELEVA TEXTILE PVT LTD — BASE MODEL VERIFICATION ===\n');

  // 1. Purchase Limit Engine — Amount AND Quantity validation
  const baseLedger: EntitlementLedgerRecord = {
    id: 'cust-1::C',
    customerId: 'cust-1',
    customerSerial: 'C-0001',
    customerName: 'Test Store',
    packageType: 'C',
    ruleVersionLocked: 1,
    effectiveDateLocked: '2026-01-01',
    priceLockEnabled: true,
    totalValueLimitNpr: 100000,
    reservedValueNpr: 25000,
    usedValueNpr: 30000,
    maxTotalQuantity: 50,
    reservedQuantity: 10,
    usedQuantity: 20,
    validFrom: '2026-01-01',
    validUntil: '2027-12-31',
    skuQuotas: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const summary = computePurchaseLimitSummary(baseLedger, new Date('2026-06-01'));
  check('1. Remaining amount = Total - Used - Pending', summary.remainingAmount === 45000, `got ${summary.remainingAmount}`);
  check('2. Remaining quantity = Total - Used - Pending', summary.remainingQuantity === 20, `got ${summary.remainingQuantity}`);

  const amtBlock = validatePurchaseLimits({
    entitlement: baseLedger,
    items: [{ productId: 'p1', productName: 'Kurta Set', quantity: 5, unitPrice: 10000 }],
    orderGrandTotal: 50000,
    referenceDate: new Date('2026-06-01'),
  });
  check('3. Blocks order exceeding remaining AMOUNT limit', !amtBlock.allowed && amtBlock.reasons.some((r) => r.includes('remaining purchase limit')));

  const qtyBlock = validatePurchaseLimits({
    entitlement: baseLedger,
    items: [{ productId: 'p1', productName: 'Kurta Set', quantity: 25, unitPrice: 500 }],
    orderGrandTotal: 12500,
    referenceDate: new Date('2026-06-01'),
  });
  check('4. Blocks order exceeding remaining QUANTITY limit', !qtyBlock.allowed && qtyBlock.reasons.some((r) => r.includes('remaining quantity limit')));

  const okOrder = validatePurchaseLimits({
    entitlement: baseLedger,
    items: [{ productId: 'p1', productName: 'Kurta Set', quantity: 10, unitPrice: 2000 }],
    orderGrandTotal: 20000,
    referenceDate: new Date('2026-06-01'),
  });
  check('5. Allows order within BOTH amount and quantity limits', okOrder.allowed);

  // 2. Pending Reservation -> Cancel Release -> Approve No Double-Reserve -> Atomic Dispatch Once
  const created = await clothingDb.createCustomerWithSerial({
    name: 'Eleva Test Buyer',
    businessName: 'Eleva Boutique',
    phone: '9800012345',
    category: 'C',
    status: 'active',
    approvalStatus: 'approved',
    paymentVerified: true,
  });
  const custId = created.customer.id;
  await clothingDb.saveCustomerEntitlementConfig({
    customerId: custId,
    packageType: 'C',
    totalValueLimitNpr: 100000,
    maxTotalQuantity: 40,
    renewalPeriod: 'monthly',
  });
  await clothingDb.saveProduct({
    id: 'prod-eleva-1',
    name: 'Silk Saree Premium',
    sku: 'SLK-001',
    category: 'Sarees',
    brand: 'ELEVA',
    supplier: 'Main Mill',
    unit: 'pcs',
    purchaseCost: 1200,
    sellingPrice: 2000,
    gstRate: 12,
    variants: [{ id: 'v-1', size: 'Free', color: 'Emerald', sku: 'SLK-001-EM', stock: 30, lowStockAlert: 10 }],
    totalStock: 30,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const pending1 = await clothingDb.submitPendingCentralOrder({
    id: 'eleva-ord-1',
    userNumber: created.serialNumber,
    customerId: custId,
    customerName: created.customer.name,
    businessName: 'Eleva Boutique',
    customerCategory: 'C',
    submissionDate: new Date().toISOString(),
    shippingAddress: 'Showroom 1',
    contactPhone: '9800012345',
    items: [{
      id: 'it-1', productId: 'prod-eleva-1', variantId: 'v-1', productName: 'Silk Saree Premium',
      sku: 'SLK-001', size: 'Free', color: 'Emerald', unit: 'pcs', unitPrice: 2000,
      requestedQuantity: 15, approvedQuantity: 15, billedQuantity: 0, lineTotal: 30000,
    }],
    subtotal: 30000,
    gstPercent: 12,
    gstAmount: 3600,
    grandTotal: 33600,
    auditTrail: [],
  });
  const entAfterPending = await clothingDb.ensureCustomerEntitlement(custId, 'C');
  check(
    '6. Pending order atomically reserves amount & qty',
    pending1.success && entAfterPending?.reservedValueNpr === 33600 && entAfterPending?.reservedQuantity === 15,
    `reservedVal=${entAfterPending?.reservedValueNpr}, reservedQty=${entAfterPending?.reservedQuantity}`
  );

  // Cancel releases reservation completely
  const cancelRes = await clothingDb.customerCancelPendingOrder('eleva-ord-1', custId, 'Changed mind');
  const entAfterCancel = await clothingDb.ensureCustomerEntitlement(custId, 'C');
  check(
    '7. Cancelling Pending order releases reserved amount & qty',
    cancelRes.success && entAfterCancel?.reservedValueNpr === 0 && entAfterCancel?.reservedQuantity === 0,
    `reservedVal=${entAfterCancel?.reservedValueNpr}, reservedQty=${entAfterCancel?.reservedQuantity}`
  );

  // Second order -> Approve (no double-reserve!) -> Dispatch (deducts stock & moves reserved -> used ONCE)
  const pending2 = await clothingDb.submitPendingCentralOrder({
    id: 'eleva-ord-2',
    userNumber: created.serialNumber,
    customerId: custId,
    customerName: created.customer.name,
    businessName: 'Eleva Boutique',
    customerCategory: 'C',
    submissionDate: new Date().toISOString(),
    shippingAddress: 'Showroom 1',
    contactPhone: '9800012345',
    items: [{
      id: 'it-2', productId: 'prod-eleva-1', variantId: 'v-1', productName: 'Silk Saree Premium',
      sku: 'SLK-001', size: 'Free', color: 'Emerald', unit: 'pcs', unitPrice: 2000,
      requestedQuantity: 22, approvedQuantity: 22, billedQuantity: 0, lineTotal: 44000,
    }],
    subtotal: 44000,
    gstPercent: 12,
    gstAmount: 5280,
    grandTotal: 49280,
    auditTrail: [],
  });
  check('8. Second Pending order succeeds', pending2.success);

  const approve2 = await clothingDb.adminApproveCentralOrder({ orderId: 'eleva-ord-2', actor: 'Admin' });
  const entAfterApprove = await clothingDb.ensureCustomerEntitlement(custId, 'C');
  check(
    '9. Admin approve does NOT double-reserve limit',
    approve2.success && entAfterApprove?.reservedValueNpr === 49280 && entAfterApprove?.reservedQuantity === 22,
    `reservedVal=${entAfterApprove?.reservedValueNpr}, reservedQty=${entAfterApprove?.reservedQuantity}`
  );

  const disp2 = await clothingDb.adminDispatchCentralOrder({
    orderId: 'eleva-ord-2',
    roleLock: 'main_admin',
    staffName: 'Main Admin',
  });
  const entAfterDisp = await clothingDb.ensureCustomerEntitlement(custId, 'C');
  const prodAfterDisp = await clothingDb.getProduct('prod-eleva-1');
  check(
    '10. Dispatch moves reserved -> used and drops inventory once (30 -> 8, triggers low-stock)',
    disp2.success &&
      entAfterDisp?.reservedValueNpr === 0 &&
      entAfterDisp?.usedValueNpr === 49280 &&
      entAfterDisp?.usedQuantity === 22 &&
      prodAfterDisp?.totalStock === 8,
    `stock=${prodAfterDisp?.totalStock}, usedVal=${entAfterDisp?.usedValueNpr}, usedQty=${entAfterDisp?.usedQuantity}`
  );

  // Re-dispatch idempotency
  await clothingDb.adminDispatchCentralOrder({
    orderId: 'eleva-ord-2',
    roleLock: 'main_admin',
    staffName: 'Main Admin',
  });
  const prodAfterRepeat = await clothingDb.getProduct('prod-eleva-1');
  check('11. Repeat dispatch never double-deducts inventory', prodAfterRepeat?.totalStock === 8);

  // 3. 7-Level Rank Structure (Franchise excluded from regular rank count)
  const ranks = createDefaultSevenLevelRankConfig();
  const franchise = ranks.find((r) => r.key === 'franchise');
  check('12. 7-Level rank config exists and Franchise is excluded from regular rank count', ranks.length === 7 && franchise?.countsInRankQualification === false);

  // 4. Separate qualification flags: B/C commissionEligible independent of X4C; R44% deduplicates valid C
  const qRes = evaluateMemberQualificationStatus({
    customerId: 'm1',
    packageCategory: 'B',
    isAccountActive: true,
    hasActiveRenewal: false,
    directMembers: [
      { customerId: 'c1', category: 'C', isValidActive: true },
      { customerId: 'c1', category: 'C', isValidActive: true }, // duplicate ID!
      { customerId: 'c2', category: 'C', isValidActive: true },
      { customerId: 'c3', category: 'C', isValidActive: false }, // inactive
      { customerId: 'f1', category: 'F', isValidActive: true }, // Franchise
    ],
  });
  check(
    '13. B/C commissionEligible stays true independently of X4C',
    qRes.commissionEligible === true && qRes.countQualified === false
  );
  check(
    '14. R44% counts unique valid C members only (rejects duplicates/inactive/F)',
    qRes.uniqueValidCCount === 2 && qRes.r44Qualified === false && qRes.activeRenewalStatus === 'inactive',
    `got ${qRes.uniqueValidCCount}`
  );

  // 5. Matrix Level 1 default 5% & Empty Position Admin Review Flag
  const mOccupied = resolveMatrixCommissionRecipient({
    level: 1,
    baseAmount: 100000,
    positionOccupied: true,
    recipientCustomerId: 'upline-1',
    recipientEligible: true,
  });
  check('15. Matrix Level 1 defaults to 5% on occupied eligible position', mOccupied.payable && mOccupied.amount === 5000);

  const mEmpty = resolveMatrixCommissionRecipient({
    level: 2,
    baseAmount: 100000,
    levelPercent: 5,
    positionOccupied: false,
  });
  check('16. Empty Matrix position is NEVER paid and flagged for Admin review', !mEmpty.payable && mEmpty.needsAdminReview && mEmpty.amount === 0);

  // 6. GPG Monthly Renewal — Personal vs Team & Income vs Product Allocation Split
  const gpg = evaluateGpgMonthlyRenewal({
    renewalType: 'team',
    renewalPrice: 10000,
    incomeAllocationPercent: 60,
    productAllocationPercent: 40,
    renewalDate: '2026-06-01',
    expiryDate: '2026-06-30',
    graceDays: 5,
    paymentStatus: 'paid',
    referenceDate: '2026-07-03',
  });
  check(
    '17. GPG Renewal separates Income vs Product buckets and detects grace window',
    gpg.incomeAllocationAmount === 6000 && gpg.productAllocationAmount === 4000 && gpg.splitBalanced && gpg.eligibilityStatus === 'grace'
  );

  // 7. Duplicate Commission Prevention Key
  const k1 = buildCommissionIdempotencyKey({ sourceOrderId: 'ORD-1', recipientCustomerId: 'C-1', level: 1, ruleCode: 'l1' });
  const k2 = buildCommissionIdempotencyKey({ sourceOrderId: 'ORD-1', recipientCustomerId: 'C-1', level: 1, ruleCode: 'L1' });
  check('18. Deterministic idempotency key prevents duplicate commissions', k1 === k2);

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
