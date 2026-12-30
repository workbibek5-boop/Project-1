/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import { clothingDb, ClothingProduct, DB_VERSION } from '../src/db/indexedDb';
import { computePurchaseLimitSummary } from '../src/utils/purchaseLimitEngine';
import { AccountingAuditLogRecord } from '../src/types';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function getLimitAuditLogs(orderId?: string): Promise<AccountingAuditLogRecord[]> {
  const all = await clothingDb.getAllAccountingAuditLogs();
  return all.filter(
    (log) =>
      log.action.startsWith('LIMIT_') && (!orderId || log.orderId === orderId)
  );
}

async function run() {
  const results: Array<{ name: string; status: 'PASS' | 'FAIL'; detail: string }> = [];

  const check = async (name: string, fn: () => Promise<string>) => {
    try {
      const detail = await fn();
      results.push({ name, status: 'PASS', detail });
    } catch (err: any) {
      results.push({ name, status: 'FAIL', detail: err?.message || String(err) });
    }
  };

  assert(DB_VERSION === 8, `Expected DB_VERSION 8 preserved, got ${DB_VERSION}`);

  const now = new Date().toISOString();
  const prodId = 'lim-test-prod-saree';
  const varId = 'lim-test-var-saree-1';
  const prod2Id = 'lim-test-prod-kurta';
  const var2Id = 'lim-test-var-kurta-1';

  const product1: ClothingProduct = {
    id: prodId,
    name: 'Eleva Royal Saree',
    sku: 'ELV-LIM-SAREE',
    category: 'Sarees',
    brand: 'ELEVA TEXTILE PVT LTD',
    supplier: 'Eleva Mill',
    unit: 'pcs',
    purchaseCost: 600,
    sellingPrice: 1000,
    gstRate: 12, // Trusted DB GST = 12%
    categoryPrices: { cat1: 1000, cat2: 1200, cat3: 1500 },
    maxOrderQuantity: 20,
    purchaseLimitCap: 100000,
    variants: [{ id: varId, size: 'Free', color: 'Emerald', sku: 'ELV-LIM-SAREE-E', stock: 50 }],
    totalStock: 50,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  const product2: ClothingProduct = {
    id: prod2Id,
    name: 'Eleva Linen Kurta',
    sku: 'ELV-LIM-KURTA',
    category: 'Kurta Sets',
    brand: 'ELEVA TEXTILE PVT LTD',
    supplier: 'Eleva Mill',
    unit: 'pcs',
    purchaseCost: 400,
    sellingPrice: 800,
    gstRate: 5, // Different trusted DB GST = 5%
    categoryPrices: { cat1: 800, cat2: 900, cat3: 1000 },
    maxOrderQuantity: 20,
    variants: [{ id: var2Id, size: 'M', color: 'Ivory', sku: 'ELV-LIM-KURTA-M', stock: 50 }],
    totalStock: 50,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  await clothingDb.saveProduct(product1);
  await clothingDb.saveProduct(product2);

  // Active payment-verified buyer: Limit ₹10,000 / 10 pcs, Cat 1 (Saree ₹1,000 + 12% GST = ₹1,120/pc)
  const buyer = await clothingDb.createCustomerWithSerial({
    name: 'Anita Verified',
    businessName: 'Anita Boutiques',
    phone: '9811111101',
    category: 'B',
    pricingCategory: 'cat1',
    status: 'active',
    approvalStatus: 'approved',
  });
  await clothingDb.saveCustomer({
    ...buyer.customer,
    paymentVerified: true,
    paymentVerifiedAt: now,
    paymentVerifiedBy: 'Main Admin',
  });
  await clothingDb.saveCustomerEntitlementConfig({
    customerId: buyer.customer.id,
    packageType: 'B',
    totalValueLimitNpr: 10000,
    maxTotalQuantity: 10,
    renewalPeriod: 'monthly',
  });

  // Unpaid buyer (paymentVerified: false)
  const unpaidBuyer = await clothingDb.createCustomerWithSerial({
    name: 'Unpaid Account',
    businessName: 'Pending Pay Store',
    phone: '9811111102',
    category: 'B',
    pricingCategory: 'cat1',
    status: 'active',
    approvalStatus: 'approved',
  });
  await clothingDb.saveCustomer({
    ...unpaidBuyer.customer,
    paymentVerified: false,
  });
  await clothingDb.saveCustomerEntitlementConfig({
    customerId: unpaidBuyer.customer.id,
    packageType: 'B',
    totalValueLimitNpr: 10000,
    maxTotalQuantity: 10,
  });

  // Separate customer for concurrent test
  const concBuyer = await clothingDb.createCustomerWithSerial({
    name: 'Concurrent Tester',
    businessName: 'Race Check Ltd',
    phone: '9811111103',
    category: 'B',
    pricingCategory: 'cat1',
    status: 'active',
    approvalStatus: 'approved',
  });
  await clothingDb.saveCustomer({ ...concBuyer.customer, paymentVerified: true });
  await clothingDb.saveCustomerEntitlementConfig({
    customerId: concBuyer.customer.id,
    packageType: 'B',
    totalValueLimitNpr: 7000, // 5 pcs @ ₹1,120 = ₹5,600 fits ONCE, 2 simultaneous orders (₹11,200) MUST NOT both pass
    maxTotalQuantity: 10,
  });

  const makeDraft = (opts: {
    id: string;
    customer?: typeof buyer;
    qty: number;
    unitPrice?: number;
    gstPercent?: number;
    productId?: string;
    sku?: string;
    idempotencyKey?: string;
    orderNumber?: string;
  }) => {
    const targetCust = opts.customer || buyer;
    const price = opts.unitPrice ?? 1000;
    const sub = opts.qty * price;
    const gstPct = opts.gstPercent ?? 12;
    const gstAmt = Number(((sub * gstPct) / 100).toFixed(2));
    return {
      id: opts.id,
      orderNumber: opts.orderNumber,
      idempotencyKey: opts.idempotencyKey,
      userNumber: targetCust.serialNumber,
      customerId: targetCust.customer.id,
      customerName: targetCust.customer.name,
      businessName: targetCust.customer.businessName || 'Test Store',
      customerCategory: 'B' as const,
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Jaipur Market',
      contactPhone: targetCust.customer.phone || '9811111101',
      items: [
        {
          id: `it-${opts.id}`,
          productId: opts.productId || prodId,
          variantId: opts.productId === prod2Id ? var2Id : varId,
          productName: opts.productId === prod2Id ? product2.name : product1.name,
          sku: opts.sku || (opts.productId === prod2Id ? product2.sku : product1.sku),
          size: opts.productId === prod2Id ? 'M' : 'Free',
          color: opts.productId === prod2Id ? 'Ivory' : 'Emerald',
          unit: 'pcs',
          requestedQuantity: opts.qty,
          approvedQuantity: 0,
          billedQuantity: 0,
          unitPrice: price,
          lineTotal: sub,
        },
      ],
      subtotal: sub,
      gstPercent: gstPct,
      gstAmount: gstAmt,
      grandTotal: Number((sub + gstAmt).toFixed(2)),
      auditTrail: [],
    };
  };

  // 1. Over-limit order blocked
  await check('1. Over-limit order blocked', async () => {
    // 10 pcs @ ₹1,120 = ₹11,200 > ₹10,000 limit
    const res = await clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-o1', qty: 10 }));
    assert(!res.success, 'Expected over-limit order to be rejected');
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 0 && s.usedAmount === 0, 'Balance must stay untouched');
    return `Blocked ₹11,200 > ₹10,000 cleanly.`;
  });

  // 2. Insufficient remaining limit blocked (after reserving ₹5,600)
  let pendingOrderA = 'lim-o2-pending';
  await check('2. Pending order reserves exact amount (incl. trusted GST)', async () => {
    const res = await clothingDb.submitPendingCentralOrder(
      makeDraft({ id: pendingOrderA, qty: 5, idempotencyKey: 'idem-lim-o2' })
    );
    assert(res.success && Boolean(res.order), `Submit failed: ${res.error}`);
    assert(res.order!.grandTotal === 5600, `Expected ₹5,600, got ₹${res.order!.grandTotal}`);
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 5600 && s.remainingAmount === 4400 && s.usedAmount === 0, `Unexpected balance: ${JSON.stringify(s)}`);
    return `Reserved ₹5,600; remaining ₹4,400.`;
  });

  await check('3. Insufficient remaining limit blocked', async () => {
    // Remaining ₹4,400; 4 pcs @ ₹1,120 = ₹4,480 > ₹4,400
    const res = await clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-o3-insuff', qty: 4 }));
    assert(!res.success, 'Expected ₹4,480 > ₹4,400 to fail');
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 5600 && s.remainingAmount === 4400, 'Pending balance must not change');
    return `Blocked ₹4,480 against ₹4,400 remaining.`;
  });

  // 4. Two simultaneous orders cannot exceed limit
  await check('4. Two simultaneous orders cannot exceed limit', async () => {
    const [r1, r2] = await Promise.all([
      clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-conc-1', customer: concBuyer, qty: 5 })),
      clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-conc-2', customer: concBuyer, qty: 5 })),
    ]);
    const wins = [r1, r2].filter((r) => r.success).length;
    const losses = [r1, r2].filter((r) => !r.success).length;
    assert(wins === 1 && losses === 1, `Expected exactly 1 win and 1 rejection, got ${wins}/${losses}`);
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(concBuyer.customer.id, 'B'));
    assert(s.pendingAmount === 5600 && s.remainingAmount === 1400, `Race leak detected: ${JSON.stringify(s)}`);
    return `1 succeeded (₹5,600 reserved), 1 rejected; remaining ₹1,400.`;
  });

  // 5. Duplicate submission / idempotencyKey does not reserve twice
  await check('5. Duplicate submission / idempotencyKey never double-reserves', async () => {
    const dupById = await clothingDb.submitPendingCentralOrder(
      makeDraft({ id: pendingOrderA, qty: 5, idempotencyKey: 'idem-lim-o2' })
    );
    assert(dupById.success && dupById.idempotentReplay === true, 'Duplicate id must return idempotentReplay');
    const dupByKey = await clothingDb.submitPendingCentralOrder(
      makeDraft({ id: 'lim-o2-retry-newid', qty: 5, idempotencyKey: 'idem-lim-o2' })
    );
    assert(dupByKey.success && dupByKey.idempotentReplay === true, 'Duplicate idempotencyKey must return idempotentReplay');
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 5600 && s.remainingAmount === 4400, `Double reservation occurred: ${JSON.stringify(s)}`);
    return `Replays returned existing order with Reserved locked at ₹5,600.`;
  });

  // 6. Cancelled order releases reservation once (and repeated cancel blocked)
  await check('6. Cancelled order releases reservation once', async () => {
    const c1 = await clothingDb.customerCancelPendingOrder(pendingOrderA, buyer.customer.id, 'Changed mind');
    assert(c1.success && c1.order?.status === 'Cancelled', `Cancel failed: ${c1.error}`);
    const c2 = await clothingDb.customerCancelPendingOrder(pendingOrderA, buyer.customer.id, 'Double cancel');
    assert(!c2.success, 'Repeated cancel must fail');
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 0 && s.remainingAmount === 10000, `Balance after cancel wrong: ${JSON.stringify(s)}`);
    return `Released ₹5,600 once; second cancel rejected; remaining restored to ₹10,000.`;
  });

  // 7. Rejected order releases reservation once
  await check('7. Rejected order releases reservation once', async () => {
    const sub = await clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-o7-rej', qty: 3 }));
    assert(sub.success, `Submit failed: ${sub.error}`);
    const rej1 = await clothingDb.adminCancelOrRejectOrder({
      orderId: 'lim-o7-rej',
      status: 'Rejected',
      reason: 'Out of batch',
      actor: 'Main Admin',
      roleLock: 'main_admin',
    });
    assert(rej1.success && rej1.order?.status === 'Rejected', `Reject failed: ${rej1.error}`);
    const rej2 = await clothingDb.adminCancelOrRejectOrder({
      orderId: 'lim-o7-rej',
      status: 'Rejected',
      reason: 'Repeat reject',
      actor: 'Main Admin',
      roleLock: 'main_admin',
    });
    assert(!rej2.success, 'Repeated reject must fail');
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 0 && s.remainingAmount === 10000, `Balance after reject wrong: ${JSON.stringify(s)}`);
    return `Released ₹3,360 once on Admin Reject; repeated reject blocked.`;
  });

  // 8. Admin approval increasing qty beyond remaining limit is blocked
  await check('8. Admin approval delta exceeding remaining limit blocked', async () => {
    const sub = await clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-o8-delta', qty: 4 })); // ₹4,480
    assert(sub.success, `Submit failed: ${sub.error}`);
    const badApprove = await clothingDb.adminApproveCentralOrder({
      orderId: 'lim-o8-delta',
      items: sub.order!.items.map((it) => ({ ...it, approvedQuantity: 10, lineTotal: 10000 })), // ₹11,200 > ₹10,000
      actor: 'Main Admin',
      roleLock: 'main_admin',
    });
    assert(!badApprove.success, 'Approval increasing beyond limit must fail');
    const okCancel = await clothingDb.adminCancelOrRejectOrder({
      orderId: 'lim-o8-delta',
      status: 'Cancelled',
      reason: 'Cleanup after delta check',
      roleLock: 'main_admin',
    });
    assert(okCancel.success, 'Cleanup cancel failed');
    return `Approval delta to ₹11,200 rejected; limit held safely.`;
  });

  // 9. Dispatch moves exact Reserved -> Used & 10. Repeated dispatch blocked
  let fullDispOrderId = 'lim-o9-full';
  await check('9. Full dispatch moves Reserved -> Used atomically', async () => {
    const sub = await clothingDb.submitPendingCentralOrder(makeDraft({ id: fullDispOrderId, qty: 2 })); // ₹2,240
    assert(sub.success, `Submit failed: ${sub.error}`);
    const app = await clothingDb.adminApproveCentralOrder({ orderId: fullDispOrderId, actor: 'Main Admin' });
    assert(app.success, `Approve failed: ${app.error}`);
    const disp = await clothingDb.adminDispatchCentralOrder({
      orderId: fullDispOrderId,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
    });
    assert(disp.success && disp.order?.status === 'Dispatched', `Dispatch failed: ${disp.error}`);
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.pendingAmount === 0 && s.usedAmount === 2240 && s.remainingAmount === 7760, `Balance wrong: ${JSON.stringify(s)}`);
    assert(s.usedQuantity === 2 && s.remainingQuantity === 8, `Qty balance wrong: ${JSON.stringify(s)}`);
    return `Moved ₹2,240 (2 pcs) from Reserved -> Used; remaining ₹7,760 / 8 pcs.`;
  });

  await check('10. Repeated dispatch blocked (no double deduction)', async () => {
    const dup = await clothingDb.adminDispatchCentralOrder({
      orderId: fullDispOrderId,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
    });
    assert(!dup.success, 'Duplicate dispatch must be blocked');
    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.usedAmount === 2240 && s.remainingAmount === 7760, `Double deduction occurred: ${JSON.stringify(s)}`);
    return `Second dispatch rejected; Used stayed ₹2,240.`;
  });

  // 11. Partial dispatch deducts only dispatched portion; remainder stays reserved until formal close
  let partialOrderId = 'lim-o11-partial';
  await check('11. Partial dispatch deducts only dispatched portion; remainder stays Reserved', async () => {
    const sub = await clothingDb.submitPendingCentralOrder(makeDraft({ id: partialOrderId, qty: 4 })); // ₹4,480
    assert(sub.success, `Submit failed: ${sub.error}`);
    const app = await clothingDb.adminApproveCentralOrder({ orderId: partialOrderId, actor: 'Main Admin' });
    assert(app.success, `Approve failed: ${app.error}`);

    // Dispatch only 1 of 4 pcs (₹1,120)
    const pDisp = await clothingDb.adminDispatchCentralOrder({
      orderId: partialOrderId,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
      partialItems: [{ productId: prodId, variantId: varId, dispatchQuantity: 1 }],
    });
    assert(pDisp.success && pDisp.order?.status === 'Partially Dispatched', `Partial dispatch failed: ${pDisp.error}`);
    assert(pDisp.order!.entitlementReservedAmount === 3360, `Expected ₹3,360 still reserved on order, got ${pDisp.order!.entitlementReservedAmount}`);
    assert(pDisp.order!.dispatchedAmount === 1120, `Expected ₹1,120 dispatched on order, got ${pDisp.order!.dispatchedAmount}`);

    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.usedAmount === 3360 && s.pendingAmount === 3360 && s.remainingAmount === 3280, `Partial balance wrong: ${JSON.stringify(s)}`);
    assert(s.usedQuantity === 3 && s.pendingQuantity === 3 && s.remainingQuantity === 4, `Partial qty wrong: ${JSON.stringify(s)}`);
    return `Dispatched 1/4 pcs (₹1,120 -> Used); ₹3,360 (3 pcs) kept Reserved.`;
  });

  await check('12. Formal close of undispatched remainder releases only Reserved, keeps Used', async () => {
    // Customer cannot cancel a Partially Dispatched order
    const custCancel = await clothingDb.customerCancelPendingOrder(partialOrderId, buyer.customer.id, 'Cancel rest');
    assert(!custCancel.success, 'Customer must not cancel Partially Dispatched order');

    // Admin closes undispatched remainder formally -> status 'Closed'
    const closeRes = await clothingDb.adminCancelOrRejectOrder({
      orderId: partialOrderId,
      status: 'Cancelled',
      reason: 'Remaining 3 pcs discontinued',
      actor: 'Main Admin',
      roleLock: 'main_admin',
    });
    assert(closeRes.success && closeRes.order?.status === 'Closed', `Expected Closed, got ${closeRes.order?.status} (${closeRes.error})`);

    const s = computePurchaseLimitSummary(await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B'));
    assert(s.usedAmount === 3360 && s.pendingAmount === 0 && s.remainingAmount === 6640, `Closed balance wrong: ${JSON.stringify(s)}`);
    assert(s.usedQuantity === 3 && s.pendingQuantity === 0 && s.remainingQuantity === 7, `Closed qty wrong: ${JSON.stringify(s)}`);

    // Closed order cannot be dispatched again
    const afterCloseDisp = await clothingDb.adminDispatchCentralOrder({
      orderId: partialOrderId,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
    });
    assert(!afterCloseDisp.success, 'Closed order must not be dispatchable');
    return `Remainder ₹3,360 released; dispatched ₹1,120 kept in Used; total Used ₹3,360, Remaining ₹6,640.`;
  });

  // 13. Tampered price / GST / unknown product / non-integer qty / unpaid account blocked or overridden
  await check('13. Tampered price, GST, unknown product, invalid qty & unpaid account blocked/overridden', async () => {
    // Unpaid account blocked
    const unpaidRes = await clothingDb.submitPendingCentralOrder(
      makeDraft({ id: 'lim-sec-unpaid', customer: unpaidBuyer, qty: 1 })
    );
    assert(!unpaidRes.success && /payment has not been verified/i.test(unpaidRes.error || ''), 'Unpaid account must be blocked');

    // Unknown product blocked (no fallback to client price!)
    const unknownRes = await clothingDb.submitPendingCentralOrder(
      makeDraft({ id: 'lim-sec-unknown', qty: 1, productId: 'fake-product-xyz', sku: 'FAKE-999', unitPrice: 1 })
    );
    assert(!unknownRes.success && /trusted catalog/i.test(unknownRes.error || ''), 'Unknown product must be rejected');

    // Non-positive / decimal qty blocked
    const zeroQtyRes = await clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-sec-zero', qty: 0 }));
    assert(!zeroQtyRes.success, 'Zero qty must be rejected');
    const fracQtyRes = await clothingDb.submitPendingCentralOrder(makeDraft({ id: 'lim-sec-frac', qty: 1.5 }));
    assert(!fracQtyRes.success, 'Decimal qty must be rejected');

    // Tampered price (₹1) AND tampered GST (0%) overridden by trusted DB price (₹1,000) & DB GST (12%)
    const tamperRes = await clothingDb.submitPendingCentralOrder(
      makeDraft({ id: 'lim-sec-tamper', qty: 1, unitPrice: 1, gstPercent: 0 })
    );
    assert(tamperRes.success && Boolean(tamperRes.order), `Tamper override order failed: ${tamperRes.error}`);
    assert(tamperRes.order!.subtotal === 1000 && tamperRes.order!.gstAmount === 120 && tamperRes.order!.grandTotal === 1120,
      `Tampered values leaked: sub=${tamperRes.order!.subtotal} gst=${tamperRes.order!.gstAmount} total=${tamperRes.order!.grandTotal}`);

    // Cleanly cancel tamper order
    await clothingDb.customerCancelPendingOrder('lim-sec-tamper', buyer.customer.id, 'Test cleanup');

    // Unauthorized roleLock / cross-customer cancel rejected
    const wrongCustCancel = await clothingDb.customerCancelPendingOrder(fullDispOrderId, unpaidBuyer.customer.id, 'Hack');
    assert(!wrongCustCancel.success && /unauthorized/i.test(wrongCustCancel.error || ''), 'Cross-customer cancel must fail');
    const staffDispatch = await clothingDb.adminDispatchCentralOrder({
      orderId: fullDispOrderId,
      roleLock: 'staff' as any,
      staffName: 'Junior Staff',
    });
    assert(!staffDispatch.success && /main admin/i.test(staffDispatch.error || ''), 'Non-admin dispatch must fail');
    const staffReject = await clothingDb.adminCancelOrRejectOrder({
      orderId: fullDispOrderId,
      status: 'Cancelled',
      reason: 'Hack',
      roleLock: 'staff',
    });
    assert(!staffReject.success && /unauthorized/i.test(staffReject.error || ''), 'Non-admin reject must fail');

    return 'Unpaid, unknown SKU, zero/decimal qty, cross-customer cancel & non-admin actions blocked; tampered ₹1/0% GST overridden to ₹1,120.';
  });

  // 14. Permanent limit audit trail complete & snapshots match
  await check('14. Permanent limit audit logs record every transition with snapshots', async () => {
    const allLogs = await getLimitAuditLogs();
    const actions = new Set(allLogs.map((l) => l.action));
    for (const required of [
      'LIMIT_RESERVED',
      'LIMIT_RELEASED',
      'LIMIT_DEDUCTED',
      'LIMIT_PARTIAL_DISPATCHED',
      'LIMIT_REMAINING_CLOSED',
    ]) {
      assert(actions.has(required as any), `Missing audit log action: ${required}`);
    }
    const sample = allLogs.find((l) => l.action === 'LIMIT_PARTIAL_DISPATCHED');
    assert(Boolean(sample?.orderId && sample?.customerId && sample?.referenceId && sample?.previousLimitBalance && sample?.newLimitBalance),
      'Audit entry missing required balance snapshots or references');
    return `Verified ${allLogs.length} permanent limit audit log entries covering Reserve, Release, Deduct, Partial Dispatch & Remainder Closed.`;
  });

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\n=== ELEVA PACKAGE LIMIT SYSTEM TEST SUITE (${passed}/${results.length} PASSED, ${failed} FAILED) ===\n`);
  for (const r of results) {
    console.log(`[${r.status}] ${r.name}\n       ${r.detail}`);
  }
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
