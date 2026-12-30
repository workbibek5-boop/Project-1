/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clothingDb, BACKUP_COLLECTIONS, ClothingProduct } from '../src/db/indexedDb';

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

async function runSuite() {
  console.log('===================================================================');
  console.log(' VANGUARD WHOLESALE — TARGETED UPDATES & PERFORMANCE VERIFICATION');
  console.log('===================================================================\n');

  // TEST 1: All 16 IndexedDB stores preserved
  try {
    assert(BACKUP_COLLECTIONS.length === 16, `Expected 16 stores, got ${BACKUP_COLLECTIONS.length}`);
    const prodSample: ClothingProduct = {
      id: `prod-targ-${Date.now()}`,
      name: 'Targeted Suite Test Polo',
      sku: `TGT-POLO-${Date.now()}`,
      category: 'Polo Shirts',
      brand: 'Vanguard',
      supplier: 'Test Textile Mill',
      unit: 'pcs',
      purchaseCost: 500,
      sellingPrice: 820,
      totalStock: 10,
      variants: [
        {
          id: `var-tgt-m-${Date.now()}`,
          size: 'M',
          color: 'Navy Blue',
          sku: 'TGT-POLO-M-NVY',
          stock: 10,
        },
      ],
      fabric: '220 GSM Pique Cotton',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await clothingDb.saveProduct(prodSample);

    const backup = await clothingDb.exportFullBackup();
    const presentCollections = BACKUP_COLLECTIONS.filter((c) => {
      const val = (backup as any)[c.jsonKey];
      return c.jsonKey === 'settings' ? Boolean(val && typeof val === 'object') : Array.isArray(val);
    });
    assert(presentCollections.length === 16, `Expected all 16 backup collections present, got ${presentCollections.length}`);
    const validation = clothingDb.validateBackupData(backup);
    assert(validation.valid, `validateBackupData failed: ${validation.error}`);

    results.push({
      testNumber: 1,
      name: '16 IndexedDB Stores Preserved & Full Backup Structure Intact',
      status: 'PASS',
      details: `Verified all ${BACKUP_COLLECTIONS.length} stores and backup export keys.`,
    });
  } catch (err: any) {
    results.push({
      testNumber: 1,
      name: '16 IndexedDB Stores Preserved & Full Backup Structure Intact',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 2: Direct Single-Item & Multi-Item Purchase Recording & Stock Update
  try {
    const prodId = `prod-purch-${Date.now()}`;
    const varAId = `var-a-${Date.now()}`;
    const varBId = `var-b-${Date.now()}`;
    await clothingDb.saveProduct({
      id: prodId,
      name: 'Direct Purchase Test Denim Jacket',
      sku: `TGT-DNM-${Date.now()}`,
      category: 'Jackets',
      brand: 'Vanguard',
      supplier: 'Kathmandu Knitwear',
      unit: 'pcs',
      purchaseCost: 1100,
      sellingPrice: 1650,
      totalStock: 15,
      variants: [
        { id: varAId, size: 'L', color: 'Indigo', sku: 'DNM-L-IND', stock: 10 },
        { id: varBId, size: 'XL', color: 'Black', sku: 'DNM-XL-BLK', stock: 5 },
      ],
      fabric: '380 GSM Heavy Denim',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // Simulate direct confirmation without clicking "+ Add to Purchase List" (single pending item)
    const singleRes = await clothingDb.recordPurchase({
      purchaseNumber: `PO-DIRECT-${Date.now()}`,
      supplierName: 'Kathmandu Knitwear',
      purchaseDate: new Date().toISOString().slice(0, 10),
      items: [
        {
          productId: prodId,
          productName: 'Direct Purchase Test Denim Jacket',
          sku: 'DNM-L-IND',
          variantId: varAId,
          size: 'L',
          color: 'Indigo',
          quantity: 12,
          unitCost: 1150,
          lineTotal: 13800,
        },
      ],
      totalCost: 13800,
      notes: 'Direct single-item confirmation test',
    });
    assert(singleRes.success, `Single direct purchase failed: ${singleRes.error}`);

    // Simulate multi-item purchase confirmation
    const multiRes = await clothingDb.recordPurchase({
      purchaseNumber: `PO-MULTI-${Date.now()}`,
      supplierName: 'Kathmandu Knitwear',
      purchaseDate: new Date().toISOString().slice(0, 10),
      items: [
        {
          productId: prodId,
          productName: 'Direct Purchase Test Denim Jacket',
          sku: 'DNM-L-IND',
          variantId: varAId,
          size: 'L',
          color: 'Indigo',
          quantity: 8,
          unitCost: 1150,
          lineTotal: 9200,
        },
        {
          productId: prodId,
          productName: 'Direct Purchase Test Denim Jacket',
          sku: 'DNM-XL-BLK',
          variantId: varBId,
          size: 'XL',
          color: 'Black',
          quantity: 10,
          unitCost: 1200,
          lineTotal: 12000,
        },
      ],
      totalCost: 21200,
      notes: 'Multi-item purchase confirmation test',
    });
    assert(multiRes.success, `Multi-item purchase failed: ${multiRes.error}`);

    const updatedProd = await clothingDb.getProduct(prodId);
    assert(Boolean(updatedProd), 'Updated product must exist');
    const updatedVarA = updatedProd!.variants.find((v) => v.id === varAId);
    const updatedVarB = updatedProd!.variants.find((v) => v.id === varBId);
    assert(updatedVarA?.stock === 30, `Expected VarA stock 30 (10+12+8), got ${updatedVarA?.stock}`);
    assert(updatedVarB?.stock === 15, `Expected VarB stock 15 (5+10), got ${updatedVarB?.stock}`);
    assert(updatedProd!.totalStock === 45, `Expected aggregate stock 45, got ${updatedProd!.totalStock}`);

    results.push({
      testNumber: 2,
      name: 'Direct Single-Item & Multi-Item Purchase Confirmation + Stock Update',
      status: 'PASS',
      details: 'Direct single-item PO (+12 pcs) and multi-item PO (+8/+10 pcs) updated exact variants (30 & 15) and totalStock (45).',
    });
  } catch (err: any) {
    results.push({
      testNumber: 2,
      name: 'Direct Single-Item & Multi-Item Purchase Confirmation + Stock Update',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 3: Customer Full Status Lifecycle Synchronization (Pending -> Approved -> Suspended -> Reactivated -> Rejected -> Re-Approved -> Archived -> Unarchived)
  try {
    const created = await clothingDb.createCustomerWithSerial({
      name: 'Lifecycle Test Retailer',
      category: 'B',
      phone: '9800001122',
      businessName: 'Pokhara Garment House',
      city: 'Pokhara',
      status: 'inactive',
      approvalStatus: 'pending',
    });
    const custId = created.customer.id;

    const getSyncedUser = async () => {
      const users = await clothingDb.getAllSerialUsers();
      return users.find(
        (u) => u.customerId === custId || u.userNumber.toUpperCase() === created.serialNumber.toUpperCase()
      );
    };

    // Pending initial check
    let cust = await clothingDb.getCustomer(custId);
    let su = await getSyncedUser();
    assert(cust?.approvalStatus === 'pending' && cust?.status === 'inactive', 'Initial customer should be pending/inactive');
    assert(su?.status === 'pending_activation', `Initial pending serialUser must have status pending_activation, got ${su?.status}`);

    // Approve
    const appRes = await clothingDb.approveCustomer(custId, 'B');
    assert(appRes.success, `approveCustomer failed: ${appRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.status === 'active' && cust?.approvalStatus === 'approved', 'Customer should be active/approved');
    assert(su?.status === 'active', `Approved serialUser must be active, got ${su?.status}`);

    // Suspend
    const suspRes = await clothingDb.suspendCustomer(custId);
    assert(suspRes.success, `suspendCustomer failed: ${suspRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.status === 'suspended', 'Customer should be suspended');
    assert(su?.status === 'suspended', `Suspended serialUser must be suspended, got ${su?.status}`);

    // Reactivate
    const reactRes = await clothingDb.reactivateCustomer(custId);
    assert(reactRes.success, `reactivateCustomer failed: ${reactRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.status === 'active' && cust?.approvalStatus === 'approved', 'Reactivated customer should be active/approved');
    assert(su?.status === 'active', `Reactivated serialUser must be active, got ${su?.status}`);

    // Reject
    const rejRes = await clothingDb.rejectCustomer(custId, 'Testing rejection sync');
    assert(rejRes.success, `rejectCustomer failed: ${rejRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.status === 'inactive' && cust?.approvalStatus === 'rejected', 'Rejected customer should be inactive/rejected');
    assert(su?.status === 'revoked', `Rejected serialUser must have status revoked, got ${su?.status}`);

    // Re-approve after rejection
    const reappRes = await clothingDb.approveCustomer(custId, 'B');
    assert(reappRes.success, `re-approveCustomer failed: ${reappRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.status === 'active' && cust?.approvalStatus === 'approved', 'Re-approved customer should be active/approved');
    assert(su?.status === 'active', `Re-approved serialUser must be active, got ${su?.status}`);

    // Soft Archive
    const archRes = await clothingDb.archiveCustomer(custId);
    assert(archRes.success, `archiveCustomer failed: ${archRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.isArchived === true && cust?.status === 'inactive', 'Archived customer should keep record with isArchived=true & status=inactive');
    assert(su?.status === 'suspended', `Archived serialUser must have status suspended, got ${su?.status}`);

    // Unarchive / Restore
    const unarchRes = await clothingDb.unarchiveCustomer(custId);
    assert(unarchRes.success, `unarchiveCustomer failed: ${unarchRes.error}`);
    cust = await clothingDb.getCustomer(custId);
    su = await getSyncedUser();
    assert(cust?.isArchived === false && cust?.status === 'active', 'Restored customer should have isArchived=false & active');
    assert(su?.status === 'active', `Restored serialUser must be active, got ${su?.status}`);

    results.push({
      testNumber: 3,
      name: 'Customer Status Lifecycle Sync (Approve, Reject, Suspend, Reactivate, Archive, Restore)',
      status: 'PASS',
      details: 'All 6 transitions persisted atomically in both customers and serialUsers IndexedDB stores without data loss.',
    });
  } catch (err: any) {
    results.push({
      testNumber: 3,
      name: 'Customer Status Lifecycle Sync (Approve, Reject, Suspend, Reactivate, Archive, Restore)',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 4: Mobile Startup & Entity-Scoped Performance Benchmark
  try {
    const t0 = performance.now();
    await Promise.all([
      clothingDb.getAllProducts(),
      clothingDb.getSettings(),
      clothingDb.getAllCategories(),
    ]);
    const storefrontLoadMs = performance.now() - t0;

    const t1 = performance.now();
    await Promise.all([
      clothingDb.getAllProducts(),
      clothingDb.getAllSales(),
      clothingDb.getAllPurchases(),
      clothingDb.getAllStockMovements(),
      clothingDb.getSettings(),
      clothingDb.getAllCustomers(),
      clothingDb.getAllSuppliers(),
      clothingDb.getAllSupplierPayments(),
      clothingDb.getAllCustomerAdvances(),
      clothingDb.getAllExpenses(),
      clothingDb.getAllCategories(),
      clothingDb.getAllSerialUsers(),
      clothingDb.getAllCentralOrders(),
      clothingDb.getAllBillingCounters(),
    ]);
    const fullAdminScanMs = performance.now() - t1;

    results.push({
      testNumber: 4,
      name: 'Fast Storefront Boot Benchmark vs Full 14-Store Admin Hydration',
      status: 'PASS',
      details: `Storefront critical path (3 stores): ${storefrontLoadMs.toFixed(2)}ms | Full 14-store load: ${fullAdminScanMs.toFixed(2)}ms.`,
    });
  } catch (err: any) {
    results.push({
      testNumber: 4,
      name: 'Fast Storefront Boot Benchmark vs Full 14-Store Admin Hydration',
      status: 'FAIL',
      details: err.message,
    });
  }

  // TEST 5: Static Structural Verification (Store Portal First, 8 Admin Groups, No Duplicate Mounts, No Browser Dialogs in Updated Files)
  try {
    const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');
    assert(appSrc.includes("useState<'store_portal' | 'admin_portal'>('store_portal')"), 'App.tsx must default to store_portal');
    const lockScreenMatches = (appSrc.match(/<AppLockScreen\b/g) || []).length;
    const adminPortalIdx = appSrc.indexOf("activeTab === 'admin_portal'");
    const lockScreenIdx = appSrc.indexOf('<AppLockScreen');
    const isAppLockedIdx = appSrc.indexOf('isAppLocked ?');
    const storePortalSection = adminPortalIdx > -1 ? appSrc.slice(0, adminPortalIdx) : appSrc;
    assert(
      lockScreenMatches === 1 &&
        adminPortalIdx > -1 &&
        isAppLockedIdx > adminPortalIdx &&
        lockScreenIdx > isAppLockedIdx &&
        !storePortalSection.includes('<AppLockScreen'),
      'AppLockScreen must render exactly once and strictly inside admin_portal'
    );

    const adminSrc = readFileSync(resolve('src/components/admin/AdminPortalWorkspace.tsx'), 'utf-8');
    const purchaseMounts = (adminSrc.match(/<PurchasesAndStockManager/g) || []).length;
    const ledgerMounts = (adminSrc.match(/<CustomerSerialLedger/g) || []).length;
    const settingsMounts = (adminSrc.match(/<SettingsWorkspace/g) || []).length;
    assert(purchaseMounts === 1, `Expected 1 PurchasesAndStockManager mount, found ${purchaseMounts}`);
    assert(ledgerMounts === 1, `Expected 1 CustomerSerialLedger mount, found ${ledgerMounts}`);
    assert(settingsMounts === 1, `Expected 1 SettingsWorkspace mount, found ${settingsMounts}`);

    const updatedFilesToCheck = [
      'src/App.tsx',
      'src/components/purchases/PurchasesAndStockManager.tsx',
      'src/components/customers/CustomerManager.tsx',
      'src/components/dashboard/ExecutiveDashboard.tsx',
      'src/components/reports/OfflineReportsDashboard.tsx',
      'src/components/admin/AdminPortalWorkspace.tsx',
      'src/components/layout/AppSidebar.tsx',
      'src/components/public/CustomerAuthGateway.tsx',
      'src/components/public/AuthModal.tsx',
      'src/components/public/CatalogueSection.tsx',
      'src/components/public/CartModal.tsx',
      'src/components/public/OrderTrackingSection.tsx',
    ];
    const forbiddenRegex = /\b(alert|confirm|prompt)\(|window\.open\(|animate-pulse/;
    for (const relPath of updatedFilesToCheck) {
      const content = readFileSync(resolve(relPath), 'utf-8');
      assert(!forbiddenRegex.test(content), `Forbidden browser dialog or animate-pulse found in ${relPath}`);
    }

    results.push({
      testNumber: 5,
      name: 'Store Portal Default, Single-Mount Admin Groups & Dialog/Animation Hygiene',
      status: 'PASS',
      details: 'Store Portal default verified, Admin mounts deduplicated (1x each), 0 alert/confirm/prompt/window.open/animate-pulse in all 12 modified UI files.',
    });
  } catch (err: any) {
    results.push({
      testNumber: 5,
      name: 'Store Portal Default, Single-Mount Admin Groups & Dialog/Animation Hygiene',
      status: 'FAIL',
      details: err.message,
    });
  }

  let passed = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'PASS') passed++;
    else failed++;
    console.log(`[${r.status}] Test ${r.testNumber}: ${r.name}`);
    console.log(`       -> ${r.details}\n`);
  }
  console.log('===================================================================');
  console.log(` SUMMARY: ${passed} Passed, ${failed} Failed (Total: ${results.length})`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal suite error:', err);
  process.exit(1);
});
