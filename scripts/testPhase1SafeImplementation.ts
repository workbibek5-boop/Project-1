/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import { clothingDb, BACKUP_COLLECTIONS, ClothingProduct, WholesaleCustomer } from '../src/db/indexedDb';

interface Phase1TestReport {
  testNumber: number;
  name: string;
  category: string;
  status: 'PASS' | 'FAIL';
  details: string;
}

const report: Phase1TestReport[] = [];

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
}

async function runTests() {
  console.log('===================================================================');
  console.log(' VANGUARD WHOLESALE — PHASE 1 SAFE IMPLEMENTATION ACCEPTANCE SUITE');
  console.log('===================================================================\n');

  // TEST 1: All 16 Collections Schema & Store Mapping Verification
  try {
    assert(BACKUP_COLLECTIONS.length === 16, `Expected 16 backup collections, found ${BACKUP_COLLECTIONS.length}`);
    const appSettingsCol = BACKUP_COLLECTIONS.find((c) => c.storeName === 'appSettings');
    assert(Boolean(appSettingsCol), 'appSettings collection must exist in BACKUP_COLLECTIONS');
    assert(appSettingsCol?.jsonKey === 'settings', 'appSettings jsonKey must be "settings" for export/import parity');

    report.push({
      testNumber: 1,
      name: 'All 16 Collections Schema & settings/appSettings Mapping',
      category: 'Backup & Restore',
      status: 'PASS',
      details: 'All 16 collections present and verified. JSON key "settings" correctly maps to IndexedDB store "appSettings".',
    });
  } catch (err: any) {
    report.push({
      testNumber: 1,
      name: 'All 16 Collections Schema & settings/appSettings Mapping',
      category: 'Backup & Restore',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 2: Multi-Variant Purchase Entry Race-Condition Prevention & Stock Consolidation
  try {
    const testProductId = `prod-p1-var-${Date.now()}`;
    const initialProduct: ClothingProduct = {
      id: testProductId,
      name: 'Phase 1 Premium Oxford Shirt',
      sku: 'OX-P1-001',
      category: 'Formal Shirts',
      brand: 'Vanguard',
      supplier: 'Himalayan Mills',
      unit: 'pcs',
      purchaseCost: 650,
      sellingPrice: 950,
      totalStock: 50,
      variants: [
        {
          id: `var-${testProductId}-m`,
          size: 'M',
          color: 'Sky Blue',
          sku: 'OX-P1-001-M-BLU',
          stock: 20,
        },
        {
          id: `var-${testProductId}-l`,
          size: 'L',
          color: 'Sky Blue',
          sku: 'OX-P1-001-L-BLU',
          stock: 30,
        },
      ],
      fabric: 'Formal 100% Cotton Oxford weave',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await clothingDb.saveProduct(initialProduct);

    // Purchase order containing 2 lines for the SAME product (Size M +15, Size L +25)
    const purchaseRes = await clothingDb.recordPurchase({
      purchaseNumber: `PUR-TEST-P1-${Date.now()}`,
      supplierName: 'Himalayan Mills Biratnagar',
      supplierBillNo: 'BILL-HMB-8801',
      purchaseDate: new Date().toISOString().slice(0, 10),
      items: [
        {
          productId: testProductId,
          variantId: `var-${testProductId}-m`,
          productName: initialProduct.name,
          sku: 'OX-P1-001-M-BLU',
          size: 'M',
          color: 'Sky Blue',
          quantity: 15,
          unitCost: 650,
          lineTotal: 15 * 650,
        },
        {
          productId: testProductId,
          variantId: `var-${testProductId}-l`,
          productName: initialProduct.name,
          sku: 'OX-P1-001-L-BLU',
          size: 'L',
          color: 'Sky Blue',
          quantity: 25,
          unitCost: 650,
          lineTotal: 25 * 650,
        },
      ],
      totalCost: (15 + 25) * 650,
    });

    assert(purchaseRes.success, `Purchase failed: ${purchaseRes.error}`);

    // Verify consolidated product updates
    const updatedProd = await clothingDb.getProduct(testProductId);
    assert(Boolean(updatedProd), 'Updated product must exist');
    const varM = updatedProd?.variants.find((v) => v.id === `var-${testProductId}-m`);
    const varL = updatedProd?.variants.find((v) => v.id === `var-${testProductId}-l`);

    assert(varM?.stock === 35, `Expected Size M stock 35, got ${varM?.stock}`);
    assert(varL?.stock === 55, `Expected Size L stock 55, got ${varL?.stock}`);
    assert(updatedProd?.totalStock === 90, `Expected totalStock 90, got ${updatedProd?.totalStock}`);

    // Verify stock movements
    const movements = await clothingDb.getAllStockMovements();
    const purchaseMovements = movements.filter((m) => m.referenceId === purchaseRes.purchase?.purchaseNumber);
    assert(purchaseMovements.length === 2, `Expected 2 stock movements, found ${purchaseMovements.length}`);
    assert(purchaseMovements[0].quantityDelta > 0, 'Movement delta must be positive');

    report.push({
      testNumber: 2,
      name: 'Multi-Variant Purchase Atomic Consolidation & Race-Free Inbound',
      category: 'Inventory & Purchases',
      status: 'PASS',
      details: 'Multiple items for same product consolidated atomically without callback race condition. Size M (20->35), Size L (30->55), totalStock (50->90).',
    });
  } catch (err: any) {
    report.push({
      testNumber: 2,
      name: 'Multi-Variant Purchase Atomic Consolidation & Race-Free Inbound',
      category: 'Inventory & Purchases',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 3: Non-Variant Garment Purchase Handling & Dynamic Variant Inbound
  try {
    const nonVarProdId = `prod-nonvar-${Date.now()}`;
    const nonVarProduct: ClothingProduct = {
      id: nonVarProdId,
      name: 'Pashmina Shawl Standard',
      sku: 'PSH-STD-001',
      category: 'Traditional & Kurtis',
      brand: 'Vanguard',
      supplier: 'Kathmandu Loom Works',
      unit: 'pcs',
      purchaseCost: 1200,
      sellingPrice: 1800,
      totalStock: 0,
      variants: [], // Legitimate non-variant garment
      fabric: 'Handmade Pashmina Shawl',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await clothingDb.saveProduct(nonVarProduct);

    const purchaseRes = await clothingDb.recordPurchase({
      purchaseNumber: `PUR-NONVAR-${Date.now()}`,
      supplierName: 'Kathmandu Loom Works',
      purchaseDate: new Date().toISOString().slice(0, 10),
      items: [
        {
          productId: nonVarProdId,
          variantId: '',
          productName: nonVarProduct.name,
          sku: 'PSH-STD-001-STD',
          size: 'Free Size',
          color: 'Natural',
          quantity: 40,
          unitCost: 1200,
          lineTotal: 40 * 1200,
        },
      ],
      totalCost: 40 * 1200,
    });

    assert(purchaseRes.success, `Non-variant purchase failed: ${purchaseRes.error}`);

    const updatedProd = await clothingDb.getProduct(nonVarProdId);
    assert(Boolean(updatedProd), 'Product must exist');
    assert(updatedProd?.totalStock === 40, `Expected totalStock 40, got ${updatedProd?.totalStock}`);
    assert(updatedProd?.variants.length === 1, `Expected 1 generated variant, found ${updatedProd?.variants.length}`);
    assert(updatedProd?.variants[0].stock === 40, `Expected variant stock 40, got ${updatedProd?.variants[0].stock}`);

    report.push({
      testNumber: 3,
      name: 'Non-Variant Product Purchase & Automatic Variant Normalization',
      category: 'Inventory & Purchases',
      status: 'PASS',
      details: 'Legitimate non-variant products (empty variants array) successfully receive inbound purchase stock, normalized into a default variant with totalStock = 40.',
    });
  } catch (err: any) {
    report.push({
      testNumber: 3,
      name: 'Non-Variant Product Purchase & Automatic Variant Normalization',
      category: 'Inventory & Purchases',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 4: Customer Status Management Unification & Soft-Archive
  try {
    const custId = `cust-p1-${Date.now()}`;
    const testCust: WholesaleCustomer = {
      id: custId,
      name: 'Patan Wholesale Traders',
      category: 'C',
      serialNumber: 'C-9901',
      fourDigitCode: '9901',
      status: 'inactive',
      approvalStatus: 'pending',
      registrationDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    await clothingDb.saveCustomer(testCust);

    // 1. Approve
    await clothingDb.approveCustomer(custId, 'C');
    let c = await clothingDb.getCustomer(custId);
    assert(c?.status === 'active' && c?.approvalStatus === 'approved', 'Customer must be active & approved');

    // 2. Suspend
    await clothingDb.suspendCustomer(custId);
    c = await clothingDb.getCustomer(custId);
    assert(c?.status === 'suspended', 'Customer must be suspended');

    // 3. Reactivate
    await clothingDb.reactivateCustomer(custId);
    c = await clothingDb.getCustomer(custId);
    assert(c?.status === 'active' && c?.approvalStatus === 'approved', 'Customer must be active');

    // 4. Soft Archive (NEVER delete)
    await clothingDb.archiveCustomer(custId);
    c = await clothingDb.getCustomer(custId);
    assert(c?.isArchived === true && c?.status === 'inactive', 'Customer must be marked isArchived: true');

    // Verify customer still exists in database
    const allCusts = await clothingDb.getAllCustomers();
    const archivedExists = allCusts.some((x) => x.id === custId);
    assert(archivedExists, 'Archived customer MUST remain in the database (never hard deleted)');

    // 5. Unarchive / Restore
    await clothingDb.unarchiveCustomer(custId);
    c = await clothingDb.getCustomer(custId);
    assert(c?.isArchived === false && c?.status === 'active', 'Customer must be unarchived and active');

    report.push({
      testNumber: 4,
      name: 'Customer Status Lifecycle & Soft Archive Persistence',
      category: 'Customer Management',
      status: 'PASS',
      details: 'Complete lifecycle verified: Pending -> Approved -> Suspended -> Reactivated -> Soft-Archived -> Restored. No hard deletion occurred.',
    });
  } catch (err: any) {
    report.push({
      testNumber: 4,
      name: 'Customer Status Lifecycle & Soft Archive Persistence',
      category: 'Customer Management',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 5: Backup Validation & Record ID Collision Detection
  try {
    const fullBackup = await clothingDb.exportFullBackup();
    const validation = clothingDb.validateBackupData(fullBackup);
    assert(validation.valid, `Backup validation failed: ${validation.error}`);
    assert(Boolean(validation.isComplete16Stores), 'Backup must contain all 16 collections');

    // Detect collisions with current database (all exported records should be detected as matching keys)
    const collisionCheck = await clothingDb.detectBackupCollisions(fullBackup);
    assert(collisionCheck.totalCollisions > 0, 'Collision detection must find matching IDs between current DB and its backup');
    assert(Boolean(collisionCheck.storeCollisions.products), 'Products store collision must be detected');

    report.push({
      testNumber: 5,
      name: 'Backup 16-Store Parity & ID Collision Pre-Warning Detection',
      category: 'Backup & Restore',
      status: 'PASS',
      details: `Full backup validated across 16 stores. Collision detector accurately flagged ${collisionCheck.totalCollisions} existing records before restore.`,
    });
  } catch (err: any) {
    report.push({
      testNumber: 5,
      name: 'Backup 16-Store Parity & ID Collision Pre-Warning Detection',
      category: 'Backup & Restore',
      status: 'FAIL',
      details: err.message,
    });
  }

  // Output test summary table
  console.log('RESULTS SUMMARY:');
  console.table(
    report.map((r) => ({
      '#': r.testNumber,
      Category: r.category,
      Test: r.name,
      Status: r.status,
      Details: r.details,
    }))
  );

  const passed = report.filter((r) => r.status === 'PASS').length;
  const failed = report.filter((r) => r.status === 'FAIL').length;
  console.log(`\nTOTAL TESTS: ${report.length} | PASSED: ${passed} | FAILED: ${failed}`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((e) => {
  console.error('Unhandled Test Runner Error:', e);
  process.exit(1);
});
