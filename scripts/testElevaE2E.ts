/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import { clothingDb, ClothingProduct } from '../src/db/indexedDb';
import { createDefaultBusinessRuleConfig } from '../src/utils/businessEngine';
import {
  normalizePricingCategory,
  resolveCustomerCategoryRate,
} from '../src/utils/categoryPricing';
import { computePurchaseLimitSummary } from '../src/utils/purchaseLimitEngine';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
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

  // Shared controlled fixtures
  const now = new Date().toISOString();
  const prodId = 'e2e-prod-kurta';
  const varId = 'e2e-var-kurta-m';
  const inactiveProdId = 'e2e-prod-inactive';
  const inactiveVarId = 'e2e-var-inactive-l';

  const product: ClothingProduct = {
    id: prodId,
    name: 'Eleva Chanderi Kurta',
    sku: 'ELV-E2E-001',
    category: 'Kurta Sets',
    brand: 'ELEVA TEXTILE PVT LTD',
    supplier: 'Eleva Mill',
    unit: 'pcs',
    purchaseCost: 650,
    sellingPrice: 1000,
    gstRate: 12,
    categoryPrices: { cat1: 1000, cat2: 1200, cat3: 1500 },
    maxOrderQuantity: 10,
    purchaseLimitCap: 50000,
    variants: [{ id: varId, size: 'M', color: 'Forest Green', sku: 'ELV-E2E-001-M', stock: 20 }],
    totalStock: 20,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  await clothingDb.saveProduct(product);

  await clothingDb.saveProduct({
    id: inactiveProdId,
    name: 'Discontinued Velvet Suit',
    sku: 'ELV-E2E-OLD',
    category: 'Ethnic',
    brand: 'ELEVA TEXTILE PVT LTD',
    supplier: 'Eleva Mill',
    unit: 'pcs',
    purchaseCost: 900,
    sellingPrice: 1800,
    categoryPrices: { cat1: 1700, cat2: 1900, cat3: 2100 },
    variants: [{ id: inactiveVarId, size: 'L', color: 'Gold', sku: 'ELV-E2E-OLD-L', stock: 5 }],
    totalStock: 5,
    isActive: false,
    createdAt: now,
    updatedAt: now,
  });

  // Create Tree-Line Head first
  const head = await clothingDb.createCustomerWithSerial({
    name: 'Meera Head',
    businessName: 'Eleva Regional Head',
    phone: '9800000001',
    category: 'F',
    pricingCategory: 'cat3',
    status: 'active',
    approvalStatus: 'approved',
  });

  // Create main E2E buyer (Package B, explicit pricingCategory cat2, Tree-Line Head = head)
  const buyer = await clothingDb.createCustomerWithSerial({
    name: 'Rohan Buyer',
    businessName: 'Rohan Textile House',
    phone: '9800000002',
    category: 'B',
    pricingCategory: 'cat2',
    status: 'active',
    approvalStatus: 'approved',
    paymentVerified: true,
  });
  await clothingDb.saveCustomer({
    ...buyer.customer,
    packageRank: 'Baron',
    customerCategory: 'Wholesale',
    pricingCategory: 'cat2',
    treeLineHeadId: head.customer.id,
    treeLineHeadCode: head.serialNumber,
    treeLineHeadName: `${head.customer.businessName} (${head.serialNumber})`,
  });

  // Assign custom customer-specific limit: ₹6,000 amount / 5 pcs qty
  const entRes = await clothingDb.saveCustomerEntitlementConfig({
    customerId: buyer.customer.id,
    packageType: 'B',
    totalValueLimitNpr: 6000,
    maxTotalQuantity: 5,
    renewalPeriod: 'monthly',
  });
  assert(entRes.success, `Failed to configure entitlement: ${entRes.error}`);

  const makeOrderDraft = (
    id: string,
    qty: number,
    unitPrice: number,
    targetProdId = prodId,
    targetVarId = varId
  ) => {
    const subtotal = qty * unitPrice;
    const gstAmount = Number((subtotal * 0.12).toFixed(2));
    return {
      id,
      userNumber: buyer.serialNumber,
      customerId: buyer.customer.id,
      customerName: buyer.customer.name,
      businessName: buyer.customer.businessName || 'Rohan Textile House',
      customerCategory: 'B' as const,
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Surat Wholesale Market',
      contactPhone: '9800000002',
      items: [
        {
          id: `line-${id}`,
          productId: targetProdId,
          variantId: targetVarId,
          productName: 'Eleva Chanderi Kurta',
          sku: 'ELV-E2E-001',
          size: 'M',
          color: 'Forest Green',
          unit: 'pcs',
          requestedQuantity: qty,
          approvedQuantity: 0,
          billedQuantity: 0,
          unitPrice,
          lineTotal: subtotal,
        },
      ],
      subtotal,
      gstPercent: 12,
      gstAmount,
      grandTotal: Number((subtotal + gstAmount).toFixed(2)),
      auditTrail: [],
    };
  };

  let happyOrderId = 'e2e-ord-happy';

  // 1. Full happy path: profile -> cat2 isolation -> pending submit -> approve adjust -> dispatch -> verify stock & limits
  await check('E2E Happy Path: Login Profile -> Cat 2 Rate -> Pending -> Approve Adjust -> Dispatch', async () => {
    const storedCust = await clothingDb.getCustomer(buyer.customer.id);
    assert(storedCust?.category === 'B', 'Package must be B');
    assert(storedCust?.pricingCategory === 'cat2', 'Pricing category must be cat2');
    assert(storedCust?.treeLineHeadCode === head.serialNumber, 'Tree-Line Head must match');

    const isolatedRate = resolveCustomerCategoryRate(product, storedCust!.pricingCategory!);
    assert(isolatedRate.price === 1200, `Expected Cat 2 rate ₹1,200, got ₹${isolatedRate.price}`);
    assert(!('cat1' in isolatedRate) && !('cat3' in isolatedRate), 'Must not expose other category prices');

    // Submit 4 pcs @ ₹1,200 = ₹4,800 + 12% GST (₹576) = ₹5,376 (<= ₹6,000, qty 4 <= 5)
    const submitRes = await clothingDb.submitPendingCentralOrder(makeOrderDraft(happyOrderId, 4, 1200));
    assert(submitRes.success && Boolean(submitRes.order), `Submit failed: ${submitRes.error}`);
    assert(submitRes.order!.grandTotal === 5376, `Expected ₹5,376, got ₹${submitRes.order!.grandTotal}`);

    const afterSubmitEnt = await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B');
    const s1 = computePurchaseLimitSummary(afterSubmitEnt);
    assert(s1.pendingAmount === 5376 && s1.usedAmount === 0, `Expected pending=5376 used=0, got ${s1.pendingAmount}/${s1.usedAmount}`);
    assert(s1.remainingAmount === 624, `Expected remaining=624, got ${s1.remainingAmount}`);
    assert(s1.pendingQuantity === 4 && s1.remainingQuantity === 1, `Expected pendingQty=4 remQty=1, got ${s1.pendingQuantity}/${s1.remainingQuantity}`);

    // Admin approval adjustment: reduce qty from 4 -> 3 (₹3,600 + 12% GST ₹432 = ₹4,032)
    const adjustedItems = submitRes.order!.items.map((it) => ({
      ...it,
      approvedQuantity: 3,
      lineTotal: 3 * 1200,
    }));
    const approveRes = await clothingDb.adminApproveCentralOrder({
      orderId: happyOrderId,
      items: adjustedItems,
      actor: 'Main Admin',
    });
    assert(approveRes.success, `Approve failed: ${approveRes.error}`);

    const afterApproveEnt = await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B');
    const s2 = computePurchaseLimitSummary(afterApproveEnt);
    assert(s2.pendingAmount === 4032 && s2.remainingAmount === 1968, `Expected pending=4032 rem=1968 after approval adjust, got ${s2.pendingAmount}/${s2.remainingAmount}`);

    // Dispatch by Main Admin
    const dispatchRes = await clothingDb.adminDispatchCentralOrder({
      orderId: happyOrderId,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
      transporterName: 'Eleva Logistics',
    });
    assert(dispatchRes.success, `Dispatch failed: ${dispatchRes.error}`);

    const afterDispatchProd = await clothingDb.getProduct(prodId);
    assert(afterDispatchProd?.totalStock === 17, `Expected stock 20-3=17, got ${afterDispatchProd?.totalStock}`);

    const afterDispatchEnt = await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B');
    const s3 = computePurchaseLimitSummary(afterDispatchEnt);
    assert(s3.pendingAmount === 0 && s3.usedAmount === 4032, `Expected pending=0 used=4032, got ${s3.pendingAmount}/${s3.usedAmount}`);
    assert(s3.remainingAmount === 1968 && s3.usedQuantity === 3 && s3.remainingQuantity === 2, `Unexpected final limits: remAmt=${s3.remainingAmount} usedQty=${s3.usedQuantity} remQty=${s3.remainingQuantity}`);

    return 'Submitted ₹5,376 (4 pcs) -> approved ₹4,032 (3 pcs) -> dispatched; stock 20->17, used ₹4,032, remaining ₹1,968 / 2 pcs.';
  });

  // 2. Duplicate dispatch prevention
  await check('Negative: Duplicate Dispatch Blocked (No Double Deduction)', async () => {
    const dupDispatch = await clothingDb.adminDispatchCentralOrder({
      orderId: happyOrderId,
      roleLock: 'main_admin',
      staffName: 'Main Admin',
    });
    assert(!dupDispatch.success, 'Duplicate dispatch must be rejected');

    const prodAfter = await clothingDb.getProduct(prodId);
    assert(prodAfter?.totalStock === 17, `Stock must remain 17 after duplicate dispatch attempt, got ${prodAfter?.totalStock}`);
    const entAfter = await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B');
    assert(Boolean(entAfter) && entAfter!.usedValueNpr === 4032, `Used limit must remain 4032, got ${entAfter?.usedValueNpr}`);
    return 'Second dispatch rejected; stock held at 17 and used limit held at ₹4,032.';
  });

  // 3. Amount limit exceeded (remaining ₹1,968; 2 pcs @ ₹1,200 + 12% = ₹2,688 > ₹1,968)
  await check('Negative: Amount Limit Exceeded Blocked', async () => {
    const res = await clothingDb.submitPendingCentralOrder(makeOrderDraft('e2e-ord-amt-over', 2, 1200));
    assert(!res.success, 'Order exceeding remaining amount limit must fail');
    const entAfter = await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B');
    assert(Boolean(entAfter) && (entAfter!.reservedValueNpr || 0) === 0, 'No pending reservation should be added on rejected order');
    return `Blocked cleanly: "${res.error}"`;
  });

  // 4. Quantity limit exceeded (remaining qty 2; try ordering 3 pcs even if client lies on price)
  await check('Negative: Quantity Limit Exceeded Blocked', async () => {
    const res = await clothingDb.submitPendingCentralOrder(makeOrderDraft('e2e-ord-qty-over', 3, 100));
    assert(!res.success, 'Order exceeding remaining quantity limit must fail');
    return `Blocked cleanly: "${res.error}"`;
  });

  // 5. Insufficient stock (use product with high maxOrderQuantity=100, low stock=4, and try dispatching 8)
  await check('Negative: Insufficient Stock Blocked', async () => {
    const scarceProdId = 'e2e-prod-scarce';
    const scarceVarId = 'e2e-var-scarce';
    await clothingDb.saveProduct({
      id: scarceProdId,
      name: 'Limited Banarasi Stole',
      sku: 'ELV-E2E-LTD',
      category: 'Stoles',
      brand: 'ELEVA TEXTILE PVT LTD',
      supplier: 'Eleva Mill',
      unit: 'pcs',
      purchaseCost: 400,
      sellingPrice: 800,
      categoryPrices: { cat1: 800, cat2: 900, cat3: 1000 },
      maxOrderQuantity: 100,
      variants: [{ id: scarceVarId, size: 'Free', color: 'Gold', sku: 'ELV-E2E-LTD-G', stock: 4 }],
      totalStock: 4,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    const scarceBuyer = await clothingDb.createCustomerWithSerial({
      name: 'High Limit Buyer',
      businessName: 'Big Wholesale Co',
      phone: '9800000099',
      category: 'F',
      pricingCategory: 'cat1',
      status: 'active',
      approvalStatus: 'approved',
      paymentVerified: true,
    });
    await clothingDb.saveCustomerEntitlementConfig({
      customerId: scarceBuyer.customer.id,
      packageType: 'F',
      totalValueLimitNpr: 500000,
      maxTotalQuantity: 500,
    });
    const stockOrderId = 'e2e-ord-nostock';
    const submitStockRes = await clothingDb.submitPendingCentralOrder({
      ...makeOrderDraft(stockOrderId, 8, 800, scarceProdId, scarceVarId),
      userNumber: scarceBuyer.serialNumber,
      customerId: scarceBuyer.customer.id,
      customerName: scarceBuyer.customer.name,
      businessName: scarceBuyer.customer.businessName || 'Big Wholesale Co',
      customerCategory: 'F',
    });
    let blockedAt = '';
    if (!submitStockRes.success) {
      blockedAt = `submission (${submitStockRes.error})`;
    } else {
      const appRes = await clothingDb.adminApproveCentralOrder({
        orderId: stockOrderId,
        actor: 'Main Admin',
      });
      if (appRes.success) {
        const dispRes = await clothingDb.adminDispatchCentralOrder({
          orderId: stockOrderId,
          roleLock: 'main_admin',
          staffName: 'Main Admin',
        });
        assert(!dispRes.success, 'Dispatch with 8 pcs against stock 4 must fail');
        blockedAt = `dispatch (${dispRes.error})`;
      } else {
        blockedAt = `approval (${appRes.error})`;
      }
    }
    const checkProd = await clothingDb.getProduct(scarceProdId);
    assert(checkProd?.totalStock === 4, `Stock must remain untouched at 4, got ${checkProd?.totalStock}`);
    return `Blocked cleanly at ${blockedAt}; stock held at 4.`;
  });

  // 6. Invalid / inactive product & invalid category string normalization
  await check('Negative: Inactive Product Rejected & Invalid Category Safely Normalized', async () => {
    const res = await clothingDb.submitPendingCentralOrder(
      makeOrderDraft('e2e-ord-inactive', 1, 1900, inactiveProdId, inactiveVarId)
    );
    assert(!res.success, 'Inactive product order must be rejected');

    const normalizedInvalid = normalizePricingCategory('invalid_tier', 'B');
    assert(normalizedInvalid === 'cat2', `Expected safe fallback to cat2 for package B, got ${normalizedInvalid}`);
    return `Inactive product rejected ("${res.error}"); invalid category normalized safely to ${normalizedInvalid}.`;
  });

  // 7. Order cancellation & pending reservation release (1 pc = ₹1,344 reserved -> released)
  await check('Edge: Order Cancellation Releases Pending Reservation', async () => {
    const cancelOrderId = 'e2e-ord-cancel';
    const subRes = await clothingDb.submitPendingCentralOrder(makeOrderDraft(cancelOrderId, 1, 1200));
    assert(subRes.success, `Setup pending order failed: ${subRes.error}`);

    const beforeCancel = computePurchaseLimitSummary(
      await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B')
    );
    assert(beforeCancel.pendingAmount === 1344 && beforeCancel.remainingAmount === 624, `Unexpected pre-cancel state: ${beforeCancel.pendingAmount}/${beforeCancel.remainingAmount}`);

    const cancelRes = await clothingDb.customerCancelPendingOrder(cancelOrderId, buyer.customer.id, 'Owner requested cancel');
    assert(cancelRes.success, `Cancel failed: ${cancelRes.error}`);

    const afterCancel = computePurchaseLimitSummary(
      await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B')
    );
    assert(afterCancel.pendingAmount === 0 && afterCancel.remainingAmount === 1968, `Expected released reservation pending=0 rem=1968, got ${afterCancel.pendingAmount}/${afterCancel.remainingAmount}`);
    return 'Reserved ₹1,344 released cleanly on cancellation; remaining restored to ₹1,968 / 2 pcs.';
  });

  // 8. Duplicate order submission / idempotency
  await check('Edge: Duplicate Order Submission Blocked / Idempotent', async () => {
    const dupId = 'e2e-ord-dup';
    const first = await clothingDb.submitPendingCentralOrder(makeOrderDraft(dupId, 1, 1200));
    assert(first.success, `First order failed: ${first.error}`);

    // Submitting exact same order ID again must NOT double-reserve
    const second = await clothingDb.submitPendingCentralOrder(makeOrderDraft(dupId, 1, 1200));
    const afterDup = computePurchaseLimitSummary(
      await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B')
    );
    assert(afterDup.pendingAmount === 1344, `Duplicate submit must NOT double-reserve; got pending=${afterDup.pendingAmount}`);

    // Clean up pending reservation via admin cancel
    await clothingDb.adminCancelOrRejectOrder({
      orderId: dupId,
      status: 'Cancelled',
      reason: 'E2E cleanup',
      actor: 'Main Admin',
    });
    return `Second submit returned success=${second.success}; pending reservation held strictly at ₹1,344 (no double reservation).`;
  });

  // 9. Customer-specific override preserved when Package default changes
  await check('Edge: Customer-Specific Limit Override Preserved Across Package Rule Changes', async () => {
    const cfg = (await clothingDb.getBusinessRuleConfig()) || createDefaultBusinessRuleConfig();
    const updatedCfg = {
      ...cfg,
      packages: {
        ...cfg.packages,
        B: {
          ...cfg.packages.B,
          entitlementMaxOrderValueNpr: 99999,
          entitlementMaxQuantity: 99,
        },
      },
    };
    const saveCfgRes = await clothingDb.saveBusinessRuleConfig({
      config: updatedCfg,
      actor: 'Main Admin',
      changeNotes: 'E2E package default update check',
    });
    assert(saveCfgRes.success, `Failed to update package rules: ${saveCfgRes.error}`);

    const entAfterPkgChange = await clothingDb.ensureCustomerEntitlement(buyer.customer.id, 'B');
    assert(Boolean(entAfterPkgChange) && entAfterPkgChange!.totalValueLimitNpr === 6000, `Customer custom limit ₹6,000 must NOT be overwritten; got ₹${entAfterPkgChange?.totalValueLimitNpr}`);
    assert(Boolean(entAfterPkgChange) && entAfterPkgChange!.maxTotalQuantity === 5, `Customer custom qty 5 must NOT be overwritten; got ${entAfterPkgChange?.maxTotalQuantity}`);
    return 'Package B default changed to ₹99,999 / 99 pcs; customer override stayed intact at ₹6,000 / 5 pcs.';
  });

  let passed = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'PASS') passed++;
    else failed++;
    console.log(`[${r.status}] ${r.name}`);
    console.log(`       -> ${r.detail}\n`);
  }
  console.log(`SUMMARY: ${passed} Passed, ${failed} Failed (Total: ${results.length})`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
