/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vanguard Wholesale / CommissionOS — Isolated Clean Test Mode & Seed Suppression Verification
 *
 * Strictly offline / in-memory (`fake-indexeddb/auto`):
 *   - Does NOT touch primary browser ClothingWholesaleDB or primary localStorage.
 *   - Does NOT connect to or modify PostgreSQL.
 */

import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import {
  CLEAN_TEST_TARGET_POSTGRES_DB,
  DEFAULT_CLEAN_TEST_INDEXEDDB_NAME,
  LEGACY_PROTECTED_INDEXEDDB_NAME,
  getCleanTestAppSettings,
  getCleanTestCompanySettings,
  isCleanTestModeEnabled,
  resolveActiveIndexedDbName,
  resolveCleanTestStorageKey,
  validateCleanTestPostgresTarget,
} from '../src/config/cleanTestConfig.ts';
import { INITIAL_CLOTHING_PRODUCTS } from '../src/data/clothingSeed.ts';
import { ALL_FASHION_CATEGORIES } from '../src/data/fashionCategories.ts';
import { ClothingDatabase, DB_NAME, DB_VERSION } from '../src/db/indexedDb.ts';

async function main(): Promise<void> {
  console.log('=== Vanguard Wholesale — Clean Test Mode & Demo Seed Suppression Verification ===');

  // 1. Default mode preserves ClothingWholesaleDB; Clean Test Mode isolates DB & storage keys
  assert.equal(DB_NAME, 'ClothingWholesaleDB', 'Legacy DB_NAME constant must remain unchanged');
  assert.equal(isCleanTestModeEnabled({}), false, 'Clean test mode must default to false');
  assert.equal(
    resolveActiveIndexedDbName({}),
    LEGACY_PROTECTED_INDEXEDDB_NAME,
    'Normal mode must retain ClothingWholesaleDB'
  );
  assert.equal(
    isCleanTestModeEnabled({ VITE_CLEAN_TEST_MODE: 'true' }),
    true
  );
  assert.equal(
    resolveActiveIndexedDbName({ VITE_CLEAN_TEST_MODE: 'true' }),
    DEFAULT_CLEAN_TEST_INDEXEDDB_NAME
  );
  assert.throws(
    () =>
      resolveActiveIndexedDbName({
        VITE_CLEAN_TEST_MODE: 'true',
        VITE_CLEAN_TEST_IDB_NAME: 'ClothingWholesaleDB',
      }),
    /refuses to target protected legacy database/
  );
  assert.equal(resolveCleanTestStorageKey('wbms_customers', {}), 'wbms_customers');
  assert.equal(
    resolveCleanTestStorageKey('wbms_customers', { VITE_CLEAN_TEST_MODE: 'true' }),
    'wbms_clean_test_customers'
  );
  console.log('PASS [1/5]: Clean-test DB name & localStorage key isolation guards verified.');

  // 2. Clean Postgres target validation enforces vanguard_dev_clean and blocks prod names
  const unconfiguredPg = validateCleanTestPostgresTarget({ VITE_CLEAN_TEST_MODE: 'true' });
  assert.equal(unconfiguredPg.valid, true);
  assert.equal(unconfiguredPg.targetDatabase, CLEAN_TEST_TARGET_POSTGRES_DB);

  const validCleanPg = validateCleanTestPostgresTarget({
    VITE_CLEAN_TEST_MODE: 'true',
    SQL_DB_NAME: 'vanguard_dev_clean',
  });
  assert.equal(validCleanPg.valid, true);

  const wrongPg = validateCleanTestPostgresTarget({
    VITE_CLEAN_TEST_MODE: 'true',
    SQL_DB_NAME: 'vanguard_production',
  });
  assert.equal(wrongPg.valid, false);
  assert.match(wrongPg.reason, /Refusing production-named database/);

  const mismatchedPg = validateCleanTestPostgresTarget({
    VITE_CLEAN_TEST_MODE: 'true',
    SQL_DB_NAME: 'some_other_db',
  });
  assert.equal(mismatchedPg.valid, false);
  console.log('PASS [2/5]: Isolated PostgreSQL target guard (vanguard_dev_clean) verified.');

  // 3. Clean-test INR system settings & company settings omit demo PII and 13% VAT assumption
  const cleanAppCfg = getCleanTestAppSettings();
  assert.equal(cleanAppCfg.currency, 'INR');
  assert.equal(cleanAppCfg.currencySymbol, '₹');
  assert.equal(cleanAppCfg.defaultVatPercent, 0);
  assert.equal(cleanAppCfg.address, '');
  assert.equal(cleanAppCfg.phone, '');

  const cleanCompCfg = getCleanTestCompanySettings();
  assert.equal(cleanCompCfg.currencyCode, 'INR');
  assert.equal(cleanCompCfg.currencySymbol, '₹');
  assert.deepEqual(cleanCompCfg.announcements, []);
  assert.deepEqual(cleanCompCfg.upcomingPlans, []);
  assert.deepEqual(cleanCompCfg.categoryLimits, { C: 101000, B: 25000, F: 7000 });
  console.log('PASS [3/5]: Clean-test INR configuration & zero-demo defaults verified.');

  // 4. Clean Test Mode IndexedDB seeding test (in-memory only) — ZERO demo records generated!
  const cleanIdb = new ClothingDatabase('CleanTestVerify_InMemory', DB_VERSION, {
    cleanTestMode: true,
  });
  assert.equal(cleanIdb.cleanTestMode, true);
  await cleanIdb.seedInitialDataIfEmpty(INITIAL_CLOTHING_PRODUCTS);
  await cleanIdb.seedAdditionalModulesIfEmpty();

  const [
    cleanProducts,
    cleanCustomers,
    cleanSerialUsers,
    cleanCentralOrders,
    cleanSales,
    cleanPurchases,
    cleanSuppliers,
    cleanExpenses,
    cleanStockMovements,
    cleanAllocations,
    cleanCommissions,
    cleanSettlements,
    cleanCategories,
    cleanBillingCounters,
    cleanSerialCounters,
    cleanSettings,
  ] = await Promise.all([
    cleanIdb.getAllProducts(),
    cleanIdb.getAllCustomers(),
    cleanIdb.getAllSerialUsers(),
    cleanIdb.getAllCentralOrders(),
    cleanIdb.getAllSales(),
    cleanIdb.getAllPurchases(),
    cleanIdb.getAllSuppliers(),
    cleanIdb.getAllExpenses(),
    cleanIdb.getAllStockMovements(),
    cleanIdb.getAllPackageAllocations(),
    cleanIdb.getAllAccountingCommissions(),
    cleanIdb.getAllAccountingSettlements(),
    cleanIdb.getAllCategories(),
    cleanIdb.getAllBillingCounters(),
    cleanIdb.getAllSerialCounters(),
    cleanIdb.getSettings(),
  ]);

  assert.equal(cleanProducts.length, 0, 'Clean test mode must seed 0 demo products');
  assert.equal(cleanCustomers.length, 0, 'Clean test mode must seed 0 demo customers');
  assert.equal(cleanSerialUsers.length, 0, 'Clean test mode must seed 0 demo serial users');
  assert.equal(cleanCentralOrders.length, 0, 'Clean test mode must seed 0 demo central orders');
  assert.equal(cleanSales.length, 0, 'Clean test mode must have 0 sales/invoices');
  assert.equal(cleanPurchases.length, 0, 'Clean test mode must have 0 purchases');
  assert.equal(cleanSuppliers.length, 0, 'Clean test mode must seed 0 demo suppliers');
  assert.equal(cleanExpenses.length, 0, 'Clean test mode must seed 0 demo expenses');
  assert.equal(cleanStockMovements.length, 0, 'Clean test mode must have 0 inventory transactions');
  assert.equal(cleanAllocations.length, 0, 'Clean test mode must have 0 package allocations');
  assert.equal(cleanCommissions.length, 0, 'Clean test mode must have 0 commissions');
  assert.equal(cleanSettlements.length, 0, 'Clean test mode must have 0 payouts/settlements');

  // Essential system config & master definitions retained; serial counters start at 0
  assert.equal(cleanCategories.length, ALL_FASHION_CATEGORIES.length);
  assert.equal(cleanBillingCounters.length, 3);
  for (const counter of cleanSerialCounters) {
    assert.equal(counter.lastNumber, 0, `Serial counter ${counter.category} must start at 0`);
  }
  assert.equal(cleanSettings.currency, 'INR');
  await cleanIdb.close();
  console.log('PASS [4/5]: Clean test mode suppresses ALL demo records while retaining master definitions.');

  // 5. Normal Production Mode Control (in-memory only) — legacy seed functionality preserved
  const normalIdb = new ClothingDatabase('NormalModeVerify_InMemory', DB_VERSION, {
    cleanTestMode: false,
  });
  assert.equal(normalIdb.cleanTestMode, false);
  await normalIdb.seedInitialDataIfEmpty(INITIAL_CLOTHING_PRODUCTS);
  await normalIdb.seedAdditionalModulesIfEmpty();

  const [normalProds, normalCusts, normalUsers, normalSuppliers, normalOrders] = await Promise.all([
    normalIdb.getAllProducts(),
    normalIdb.getAllCustomers(),
    normalIdb.getAllSerialUsers(),
    normalIdb.getAllSuppliers(),
    normalIdb.getAllCentralOrders(),
  ]);
  assert.ok(normalProds.length > 0, 'Normal mode must retain product seeding');
  assert.ok(normalCusts.length > 0, 'Normal mode must retain customer seeding');
  assert.ok(normalUsers.length > 0, 'Normal mode must retain serial user seeding');
  assert.ok(normalSuppliers.length > 0, 'Normal mode must retain supplier seeding');
  assert.ok(normalOrders.length > 0, 'Normal mode must retain central order seeding');
  await normalIdb.close();
  console.log('PASS [5/5]: Normal production seeding behavior verified intact.');

  console.log('=== ALL CLEAN TEST MODE VERIFICATION CHECKS PASSED (5/5) ===');
}

main().catch((err) => {
  console.error('Clean Test Mode Verification Failed:', err);
  process.exit(1);
});
