/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clothingDb, ClothingProduct } from '../src/db/indexedDb';
import {
  DEFAULT_FUTURE_PLANS,
  normalizePricingCategory,
  resolveCustomerCategoryRate,
} from '../src/utils/categoryPricing';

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

  // 1. Three independent category rates isolation
  await check('3 Independent Category Rates Resolution & Isolation', async () => {
    const product: Pick<ClothingProduct, 'sellingPrice' | 'categoryPrices'> = {
      sellingPrice: 1000,
      categoryPrices: { cat1: 900, cat2: 1050, cat3: 1200 },
    };
    const r1 = resolveCustomerCategoryRate(product, 'cat1');
    const r2 = resolveCustomerCategoryRate(product, 'cat2');
    const r3 = resolveCustomerCategoryRate(product, 'cat3');
    assert(r1.price === 900 && !r1.isFallbackToBase, `Expected cat1=900, got ${r1.price}`);
    assert(r2.price === 1050 && !r2.isFallbackToBase, `Expected cat2=1050, got ${r2.price}`);
    assert(r3.price === 1200 && !r3.isFallbackToBase, `Expected cat3=1200, got ${r3.price}`);
    assert(!('cat2' in r1) && !('cat3' in r1), 'Resolved rate object must not leak other categories');

    const fallback = resolveCustomerCategoryRate({ sellingPrice: 800, categoryPrices: { cat1: 750 } }, 'cat2');
    assert(fallback.price === 800 && fallback.isFallbackToBase, 'Unset category must fall back safely to base sellingPrice');
    return 'Verified Cat 1 (₹900), Cat 2 (₹1,050), Cat 3 (₹1,200) isolation + safe fallback.';
  });

  // 2. Authoritative DB rate overrides tampered client price during order submission
  await check('Authoritative DB Price Resolution Blocks Tampered Client Prices', async () => {
    const prodId = `prod-cat-${Date.now()}`;
    const varId = `var-cat-${Date.now()}`;
    await clothingDb.saveProduct({
      id: prodId,
      name: 'Eleva Silk Kurta',
      sku: `ELV-SLK-${Date.now()}`,
      category: 'Kurta Sets',
      brand: 'ELEVA TEXTILE PVT LTD',
      supplier: 'Eleva Mill',
      unit: 'pcs',
      purchaseCost: 600,
      sellingPrice: 1000,
      gstRate: 12,
      categoryPrices: { cat1: 1100, cat2: 1250, cat3: 1400 },
      maxOrderQuantity: 10,
      purchaseLimitCap: 50000,
      variants: [{ id: varId, size: 'M', color: 'Forest Green', sku: `ELV-M-${Date.now()}`, stock: 50 }],
      totalStock: 50,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const created = await clothingDb.createCustomerWithSerial({
      name: 'Cat2 Buyer',
      category: 'B',
      pricingCategory: 'cat2',
      phone: '9876543210',
      businessName: 'Eleva Partner Store',
      status: 'active',
      approvalStatus: 'approved',
      paymentVerified: true,
    });

    await clothingDb.saveCustomerEntitlementConfig({
      customerId: created.customer.id,
      packageType: 'B',
      totalValueLimitNpr: 50000,
      maxTotalQuantity: 50,
    });

    // Attempt to submit with tampered unitPrice = ₹10 (should be overridden to ₹1,250!)
    const orderRes = await clothingDb.submitPendingCentralOrder({
      id: `ord-tamper-${Date.now()}`,
      userNumber: created.serialNumber,
      customerId: created.customer.id,
      customerName: created.customer.name,
      businessName: 'Eleva Partner Store',
      customerCategory: 'B',
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Mumbai Showroom',
      contactPhone: '9876543210',
      items: [
        {
          id: `it-1-${Date.now()}`,
          productId: prodId,
          variantId: varId,
          productName: 'Eleva Silk Kurta',
          sku: `ELV-SLK-${Date.now()}`,
          size: 'M',
          color: 'Forest Green',
          unit: 'pcs',
          requestedQuantity: 2,
          approvedQuantity: 0,
          billedQuantity: 0,
          unitPrice: 10, // TAMPERED!
          lineTotal: 20, // TAMPERED!
        },
      ],
      subtotal: 20,
      gstPercent: 12,
      gstAmount: 2.4,
      grandTotal: 22.4,
      auditTrail: [],
    });

    assert(orderRes.success && Boolean(orderRes.order), `Order failed: ${orderRes.error}`);
    assert(orderRes.order!.items[0].unitPrice === 1250, `Expected authoritative cat2 rate ₹1,250, got ₹${orderRes.order!.items[0].unitPrice}`);
    assert(orderRes.order!.subtotal === 2500, `Expected subtotal ₹2,500, got ₹${orderRes.order!.subtotal}`);
    assert(orderRes.order!.gstAmount === 300, `Expected GST 12% = ₹300, got ₹${orderRes.order!.gstAmount}`);
    assert(orderRes.order!.grandTotal === 2800, `Expected grandTotal ₹2,800, got ₹${orderRes.order!.grandTotal}`);
    assert(orderRes.order!.entitlementReservedAmount === 2800, `Expected reserved ₹2,800, got ₹${orderRes.order!.entitlementReservedAmount}`);

    // Product maxOrderQuantity cap check (15 > 10)
    const capRes = await clothingDb.submitPendingCentralOrder({
      id: `ord-qtycap-${Date.now()}`,
      userNumber: created.serialNumber,
      customerId: created.customer.id,
      customerName: created.customer.name,
      businessName: 'Eleva Partner Store',
      customerCategory: 'B',
      submissionDate: new Date().toISOString(),
      shippingAddress: 'Mumbai Showroom',
      contactPhone: '9876543210',
      items: [
        {
          id: `it-2-${Date.now()}`,
          productId: prodId,
          variantId: varId,
          productName: 'Eleva Silk Kurta',
          sku: `ELV-SLK-${Date.now()}`,
          size: 'M',
          color: 'Forest Green',
          unit: 'pcs',
          requestedQuantity: 15,
          approvedQuantity: 0,
          billedQuantity: 0,
          unitPrice: 1250,
          lineTotal: 18750,
        },
      ],
      subtotal: 18750,
      gstPercent: 12,
      gstAmount: 2250,
      grandTotal: 21000,
      auditTrail: [],
    });
    assert(!capRes.success && /maximum allowed/i.test(capRes.error || ''), 'Product maxOrderQuantity cap must reject qty 15 > 10');

    return 'Tampered ₹10 rate overridden to DB Cat 2 ₹1,250 (₹2,800 incl. 12% GST reserved); qty cap 15>10 blocked.';
  });

  // 3. Company Future Plans CMS CRUD + Publish + Reorder in existing settings store (zero IDB bump)
  await check('Future Plans CMS Persist, Publish Filter & Reorder (Zero IDB Bump)', async () => {
    const current = await clothingDb.getSettings();
    const plans = [
      { ...DEFAULT_FUTURE_PLANS[0], id: 'p-a', sortOrder: 1, isPublished: true },
      { ...DEFAULT_FUTURE_PLANS[1], id: 'p-b', sortOrder: 2, isPublished: false },
    ];
    await clothingDb.saveSettings({ ...current, futurePlans: plans });
    const reloaded = await clothingDb.getSettings();
    assert((reloaded.futurePlans || []).length === 2, 'Expected 2 saved future plans');
    const publishedOnly = (reloaded.futurePlans || []).filter((p) => p.isPublished);
    assert(publishedOnly.length === 1 && publishedOnly[0].id === 'p-a', 'Only published plan p-a should be public');
    return 'Future Plans persist cleanly in settings store; unpublished plans excluded from public view.';
  });

  // 4. Package -> Pricing Category normalization with Admin custom mapping override
  await check('Package-to-Pricing-Category Normalization & Explicit Override', async () => {
    assert(normalizePricingCategory(undefined, 'C') === 'cat1', 'Legacy C default -> cat1');
    assert(normalizePricingCategory(undefined, 'B') === 'cat2', 'Legacy B default -> cat2');
    assert(normalizePricingCategory(undefined, 'F') === 'cat3', 'Legacy F default -> cat3');
    assert(normalizePricingCategory('cat3', 'C') === 'cat3', 'Explicit cat3 overrides package C');
    assert(normalizePricingCategory(undefined, 'F', { F: 'cat1' }) === 'cat1', 'Custom map overrides F -> cat1');
    return 'Explicit pricingCategory > custom package map > safe legacy default verified.';
  });

  // 5. Public website & safety invariants static check
  await check('Public Website Entry, Locked Palette & Safety Invariants', async () => {
    const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');
    assert(appSrc.includes('PublicCompanyWebsite'), 'App.tsx must mount PublicCompanyWebsite');
    assert(appSrc.includes('isPublicWebsiteLanding'), 'Public website must render full-screen before login');

    const pubSrc = readFileSync(resolve('src/components/public/PublicCompanyWebsite.tsx'), 'utf-8');
    assert(!pubSrc.includes('sellingPrice') && !pubSrc.includes('categoryPrices'), 'Public website must NEVER reference confidential prices');
    assert(!/\b(alert|confirm|prompt)\(|window\.open\(|animate-pulse/.test(pubSrc), 'No browser dialogs or animate-pulse in PublicCompanyWebsite');

    const dbSrc = readFileSync(resolve('src/db/indexedDb.ts'), 'utf-8');
    const storeCount = (dbSrc.match(/createObjectStore\(/g) || []).length;
    assert(dbSrc.includes('DB_VERSION = 8'), 'DB_VERSION must stay 8');
    assert(storeCount === 37, `Expected 37 IndexedDB stores, found ${storeCount}`);

    const impSrc = readFileSync(resolve('src/services/selectiveImporter.ts'), 'utf-8');
    assert(impSrc.includes('PHASE2_COMMIT_GATE_3_ENABLED = false'), 'PHASE2_COMMIT_GATE_3_ENABLED must stay false');

    return 'Public landing, zero price exposure, DB_VERSION=8, 37 stores, Gate 3 OFF all verified.';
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
