/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Phase 2 Schema, Append-Only DDL & Dry-Run Importer Offline Verification
 *
 * Strictly offline / zero-write:
 *   - Does NOT connect to PostgreSQL or run migrations.
 *   - Does NOT touch IndexedDB (ClothingWholesaleDB).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getTableName } from 'drizzle-orm';
import {
  auditLogs,
  categories,
  companySettings,
  idempotencyKeys,
  importBatchConflicts,
  importBatches,
  productVariants,
  products,
  stockMovements,
  storeInventory,
  stores,
  suppliers,
  systemCounters,
} from '../src/db/schema.ts';
import {
  PHASE2_COMMIT_GATE_3_ENABLED,
  Phase2CommitDisabledError,
  computeBackupSha256,
  normalizeSkuKey,
  runPhase2Commit,
  runPhase2DryRun,
  stripInternalProductFields,
  toCustomerCatalogDtoList,
  toCustomerCatalogProductDto,
  toCustomerCatalogVariantDto,
  toCustomerInvoiceDto,
} from '../src/services/selectiveImporter.ts';

async function main(): Promise<void> {
  console.log('=== Vanguard Wholesale — Phase 2 Offline Verification ===');

  // 1. Verify all 13 cumulative Drizzle schema tables (5 Phase 1 + 8 Phase 2)
  const expectedTables: Array<[string, string]> = [
    ['stores', getTableName(stores)],
    ['company_settings', getTableName(companySettings)],
    ['system_counters', getTableName(systemCounters)],
    ['idempotency_keys', getTableName(idempotencyKeys)],
    ['audit_logs', getTableName(auditLogs)],
    ['categories', getTableName(categories)],
    ['products', getTableName(products)],
    ['product_variants', getTableName(productVariants)],
    ['suppliers', getTableName(suppliers)],
    ['store_inventory', getTableName(storeInventory)],
    ['stock_movements', getTableName(stockMovements)],
    ['import_batches', getTableName(importBatches)],
    ['import_batch_conflicts', getTableName(importBatchConflicts)],
  ];
  for (const [expected, actual] of expectedTables) {
    assert.equal(actual, expected, `Expected table ${expected}, got ${actual}`);
  }
  console.log('PASS [1/10]: All 13 cumulative schema tables (5 Phase 1 + 8 Phase 2) verified.');

  // 2. Verify Drizzle journal + 0001 + 0002 SQL migrations & strict database constraints
  const journalPath = path.resolve(process.cwd(), 'drizzle/meta/_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  assert.ok(Array.isArray(journal.entries) && journal.entries.length >= 3, 'Expected 3 migration entries');

  const sql0001Path = path.resolve(process.cwd(), `drizzle/${journal.entries[1].tag}.sql`);
  const sql0002Path = path.resolve(process.cwd(), `drizzle/${journal.entries[2].tag}.sql`);
  assert.ok(fs.existsSync(sql0001Path), `Missing migration: ${sql0001Path}`);
  assert.ok(fs.existsSync(sql0002Path), `Missing migration: ${sql0002Path}`);

  const sql0001 = fs.readFileSync(sql0001Path, 'utf8');
  const sql0002 = fs.readFileSync(sql0002Path, 'utf8');

  assert.ok(!/\bDROP\s+TABLE\b/i.test(sql0001), '0001 must not DROP tables');
  assert.ok(!/\bTRUNCATE\b/i.test(sql0001), '0001 must not TRUNCATE tables');
  assert.ok(sql0001.includes('uq_products_sku_norm'), 'Missing uq_products_sku_norm');
  assert.ok(sql0001.includes('uq_product_variants_sku_norm'), 'Missing uq_product_variants_sku_norm');
  assert.ok(sql0001.includes('lower(btrim("sku"))'), 'Missing case-insensitive SKU expression index');
  assert.ok(sql0001.includes('uq_store_inventory_store_variant'), 'Missing store_inventory unique index');
  assert.ok(sql0001.includes('uq_import_batches_active_commit_sha'), 'Missing active commit SHA partial unique index');
  assert.ok(sql0001.includes('uq_import_batch_conflict_dedup'), 'Missing conflict dedup unique index');
  assert.ok(sql0001.includes('chk_stock_movements_type_deltas'), 'Missing stock_movements delta CHECK');
  assert.ok(!sql0001.includes('sale_refund') && !sql0001.includes('purchase_return'), 'Must exclude return/refund movements');

  assert.ok(sql0002.includes('trg_stock_movements_no_update_delete'), 'Missing UPDATE/DELETE trigger');
  assert.ok(sql0002.includes('trg_stock_movements_no_truncate'), 'Missing TRUNCATE trigger');
  assert.ok(sql0002.includes('BEFORE TRUNCATE ON "stock_movements"'), 'Missing BEFORE TRUNCATE clause');
  assert.ok(sql0002.includes('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "stock_movements" FROM PUBLIC'), 'Missing REVOKE');
  console.log('PASS [2/10]: 0001 + 0002 SQL DDL, constraints, indexes, and append-only triggers verified.');

  // 3. Verify SKU normalization + intra-backup & existing DB duplicate detection
  assert.equal(normalizeSkuKey('ABC-01'), 'abc-01');
  assert.equal(normalizeSkuKey('  abc-01 '), 'abc-01');

  const sampleBackup = {
    version: 8,
    exportDate: '2026-12-17T00:00:00.000Z',
    categories: [{ id: 'cat-1', code: 'SHIRTS', name: 'Formal Shirts' }],
    suppliers: [
      { id: 'sup-1', code: 'SUP-01', name: 'Surat Textile Mill', openingBalanceNpr: 50000 },
      { id: 'sup-2', name: '   ' }, // invalid supplier
    ],
    products: [
      {
        id: 'prod-1',
        sku: 'SHRT-001',
        name: 'Cotton Twill Shirt',
        category: 'Formal Shirts',
        purchaseCost: 650,
        sellingPrice: 1250,
        gstRate: 13, // legacy Nepal 13% VAT — must fail India GST slab check
        variants: [
          { id: 'var-1', sku: 'ABC-01', size: 'M', color: 'White', stock: 12 },
          { id: 'var-2', sku: 'abc-01', size: 'L', color: 'White', stock: 8 },
          { id: 'var-3', sku: ' ABC-01 ', size: 'XL', color: 'White', stock: 5 },
          { id: 'var-4', sku: '   ', size: 'XXL', color: 'White', stock: 3 },
          { id: 'var-5', sku: 'EX-100', size: 'S', color: 'Blue', stock: 4 },
          { id: 'var-6', sku: 'CLEAN-01', size: 'M', color: 'Black', stock: 10 },
        ],
      },
      {
        id: 'prod-2',
        sku: 'KURTA-01',
        name: 'Linen Kurta',
        category: 'Formal Shirts',
        purchaseCost: null, // missing cost
        sellingPrice: 1500,
        gstRate: 5, // valid India slab
        variants: [{ id: 'var-7', sku: 'KRT-M-01', size: 'M', color: 'Cream', stock: -2 }],
      },
    ],
    // Legacy collections that MUST be excluded in Phase 2
    purchases: [{ id: 'pur-1' }],
    sales: [{ id: 'sal-1' }],
    customers: [{ id: 'cust-1' }],
    serialUsers: [{ id: 'usr-1' }],
    supplierPayments: [{ id: 'sp-1' }],
    accountingCommissions: [{ id: 'com-1' }],
    matrixPlacements: [{ id: 'mat-1' }],
    binaryNodes: [{ id: 'bin-1' }],
    gpgMonthlyStates: [{ id: 'gpg-1' }],
  };

  const dryRunUnassigned = runPhase2DryRun(sampleBackup, {
    existingSnapshot: { variantSkus: ['ex-100'] },
  });

  assert.equal(dryRunUnassigned.mode, 'dry_run');
  assert.equal(dryRunUnassigned.writesExecuted, false);
  assert.equal(dryRunUnassigned.commitGateLocked, true);
  assert.equal(dryRunUnassigned.targetStoreId, null, 'Must NOT force default MAIN store');
  assert.equal(dryRunUnassigned.counts.stagedInventoryRows, 0, 'Unassigned store must stage 0 inventory rows');
  assert.ok(dryRunUnassigned.ignoredCollections.includes('purchases'));
  assert.ok(dryRunUnassigned.ignoredCollections.includes('accountingCommissions'));
  assert.ok(dryRunUnassigned.ignoredCollections.includes('matrixPlacements'));
  assert.ok(dryRunUnassigned.ignoredCollections.includes('binaryNodes'));
  assert.ok(dryRunUnassigned.ignoredCollections.includes('gpgMonthlyStates'));

  // Variants ABC-01, abc-01, " ABC-01 ", blank, and EX-100 must all be blocked (only CLEAN-01 + KRT-M-01 staged)
  const stagedVariantSkus = dryRunUnassigned.staged.variants.map((v) => v.sku);
  assert.deepEqual(stagedVariantSkus, ['CLEAN-01', 'KRT-M-01']);

  assert.equal(dryRunUnassigned.conflictsByType['duplicate_variant_sku'], 4);
  assert.equal(dryRunUnassigned.conflictsByType['missing_or_invalid_sku'], 1);
  assert.equal(dryRunUnassigned.conflictsByType['missing_or_invalid_gst_rate'], 1);
  assert.equal(dryRunUnassigned.conflictsByType['missing_or_ambiguous_purchase_cost'], 1);
  assert.equal(dryRunUnassigned.conflictsByType['unverified_wholesale_price'], 2);
  assert.equal(dryRunUnassigned.conflictsByType['negative_or_invalid_stock'], 1);
  assert.ok((dryRunUnassigned.conflictsByType['missing_store_assignment'] ?? 0) >= 1);
  assert.equal(dryRunUnassigned.conflictsByType['invalid_supplier_record'], 1);
  console.log('PASS [3/10]: Duplicate SKU normalization, excluded collections & unassigned store safety verified.');

  // 4. Verify MRP, Wholesale Price, Internal Cost Stripping & GST invariants
  for (const prod of dryRunUnassigned.staged.products) {
    assert.equal(prod.currencyCode, 'INR');
    assert.equal(prod.wholesalePriceAmount, null, 'Legacy sellingPrice must NOT be auto-approved');
    assert.equal(prod.wholesalePriceNeedsReview, true);
    assert.equal(prod.purchaseCostAmount, null, 'Purchase cost must require verification and never be invented');
    assert.equal(prod.purchaseCostNeedsReview, true);
    assert.equal(prod.gstNeedsReview, true);
    assert.equal(prod.isActive, false, 'Imported products stay inactive until Admin review');

    const customerSafe = stripInternalProductFields(prod);
    assert.equal('purchaseCostAmount' in customerSafe, false);
    assert.equal('purchaseCostNeedsReview' in customerSafe, false);
    assert.equal('wholesalePriceNeedsReview' in customerSafe, false);
    assert.equal('gstRatePercent' in customerSafe, false);
    assert.equal('gstNeedsReview' in customerSafe, false);
    assert.equal('legacySnapshotJsonb' in customerSafe, false);
  }
  const prod1 = dryRunUnassigned.staged.products.find((p) => p.sku === 'SHRT-001');
  assert.equal(prod1?.gstRatePercent, null, 'Invalid 13% legacy GST must become null');
  const prod2 = dryRunUnassigned.staged.products.find((p) => p.sku === 'KURTA-01');
  assert.equal(prod2?.gstRatePercent, 5, 'Valid 5% India slab preserved only as unverified candidate');

  for (const variant of dryRunUnassigned.staged.variants) {
    assert.equal(variant.mrpAmount, null, 'mrp_amount must ALWAYS import as null');
    assert.equal(variant.mrpNeedsReview, true, 'mrp_needs_review must ALWAYS be true');
  }
  console.log('PASS [4/10]: MRP=null, non-auto-12% GST, internal cost stripping & review flags verified.');

  // 5. Verify Approved Store dry-run stages storeInventory & opening_import movement cleanly
  const dryRunWithApprovedStore = runPhase2DryRun(sampleBackup, {
    existingSnapshot: { variantSkus: ['ex-100'] },
    targetStore: {
      storeId: 'store-approved-1',
      approvedBy: 'admin-owner-1',
      approvedAt: '2026-12-17T06:40:00.000Z',
    },
  });
  assert.equal(dryRunWithApprovedStore.targetStoreId, 'store-approved-1');
  assert.equal(dryRunWithApprovedStore.counts.stagedInventoryRows, 1);
  assert.equal(dryRunWithApprovedStore.staged.storeInventory[0]?.variantId, 'var-6');
  assert.equal(dryRunWithApprovedStore.staged.openingMovements[0]?.movementType, 'opening_import');
  assert.equal(dryRunWithApprovedStore.staged.openingMovements[0]?.onHandDelta, 10);
  assert.equal(dryRunWithApprovedStore.staged.openingMovements[0]?.reservedDelta, 0);
  assert.equal(dryRunUnassigned.sourceSha256, dryRunWithApprovedStore.sourceSha256);
  assert.equal(dryRunUnassigned.workerLockKey, dryRunWithApprovedStore.workerLockKey);
  console.log('PASS [5/10]: Approved target_store dry-run staging & deterministic SHA-256 verified.');

  // 6. Verify Commit Import remains hard-disabled until Gate 3
  assert.equal(PHASE2_COMMIT_GATE_3_ENABLED, false);
  await assert.rejects(() => runPhase2Commit(), Phase2CommitDisabledError);
  console.log('PASS [6/10]: Gate 3 commit lock verified (ERR_COMMIT_DISABLED_AWAITING_GATE_3).');

  // 7. Regression B1: Existing PostgreSQL Category Mapping (omitted, by-name, by-code, duplicate, missing)
  const b1ExistingCats = [
    { id: 'pg-cat-denim', code: 'DENIM', name: 'Denim Jeans' },
    { id: 'pg-cat-kurta', code: 'KURTA', name: 'Ethnic Kurtas' },
  ];
  const b1DryRun = runPhase2DryRun(
    {
      version: 8,
      // Existing category omitted intentionally for Denim & Kurta; duplicate incoming category included
      categories: [
        { id: 'inc-dup-1', code: 'TEE-A', name: 'Cotton Tees' },
        { id: 'inc-dup-2', code: 'TEE-B', name: '  cotton tees ' },
      ],
      products: [
        {
          id: 'p-pg-by-name',
          sku: 'DNM-101',
          name: 'Selvedge Denim Jeans',
          category: '  denim jeans ', // matched by name to omitted PG category
          purchaseCost: 900,
          sellingPrice: 1650,
          gstRate: 5,
          variants: [{ id: 'v-pg-1', sku: 'DNM-101-32', size: '32', color: 'Indigo', stock: 10 }],
        },
        {
          id: 'p-pg-by-code',
          sku: 'KRT-202',
          name: 'Handloom Cotton Kurta',
          categoryCode: 'kurta', // matched by code to omitted PG category
          purchaseCost: 600,
          sellingPrice: 1200,
          gstRate: 5,
          variants: [{ id: 'v-pg-2', sku: 'KRT-202-L', size: 'L', color: 'Ivory', stock: 5 }],
        },
        {
          id: 'p-dup-cat',
          sku: 'TEE-303',
          name: 'Basic Crew Tee',
          category: 'Cotton Tees', // references ambiguous duplicate incoming category
          purchaseCost: 200,
          sellingPrice: 450,
          gstRate: 5,
          variants: [{ id: 'v-dup-cat', sku: 'TEE-303-M', size: 'M', color: 'Black', stock: 4 }],
        },
        {
          id: 'p-missing-cat',
          sku: 'MIS-404',
          name: 'Unknown Category Blazer',
          category: 'Nonexistent Blazers',
          purchaseCost: 2000,
          sellingPrice: 3800,
          gstRate: 12,
          variants: [{ id: 'v-mis-cat', sku: 'MIS-404-40', size: '40', color: 'Navy', stock: 2 }],
        },
      ],
    },
    {
      existingSnapshot: { categories: b1ExistingCats },
      targetStore: {
        storeId: 'store-b1',
        approvedBy: 'admin-1',
        approvedAt: '2026-12-17T07:00:00.000Z',
      },
    }
  );

  // Valid products referencing omitted PG categories MUST NOT be silently skipped!
  const b1StagedById = new Map(b1DryRun.staged.products.map((p) => [p.id, p]));
  assert.equal(b1StagedById.get('p-pg-by-name')?.categoryId, 'pg-cat-denim');
  assert.equal(b1StagedById.get('p-pg-by-code')?.categoryId, 'pg-cat-kurta');
  assert.equal(b1StagedById.has('p-dup-cat'), false, 'Product in duplicate category must be blocked');
  assert.equal(b1StagedById.has('p-missing-cat'), false, 'Product with missing category must be blocked');
  assert.ok(
    b1DryRun.conflicts.some(
      (c) => c.entityType === 'category' && c.conflictType === 'missing_category'
    ),
    'Duplicate category names must produce explicit conflicts'
  );
  assert.ok(
    b1DryRun.conflicts.some(
      (c) => c.entityType === 'product' && c.sourceRecordId === 'p-missing-cat' && c.conflictType === 'missing_category'
    ),
    'Missing category must produce explicit product conflict'
  );
  console.log('PASS [7/10]: B1 existing PG category mapping (omitted/by-name/by-code/duplicate/missing) verified.');

  // 8. Regression B2: SHA256 Canonicalization across whitespace, key order, string/object & malformed JSON
  const objA = {
    version: 8,
    meta: { b: 2, a: 1 },
    products: [{ sku: 'SKU-1', name: 'Shirt', nested: { z: true, a: false } }],
  };
  const objB = {
    products: [{ nested: { a: false, z: true }, name: 'Shirt', sku: 'SKU-1' }],
    meta: { a: 1, b: 2 },
    version: 8,
  };
  const jsonCompact = JSON.stringify(objB);
  const jsonPretty = JSON.stringify(objB, null, 2);
  const jsonExtraSpaces = `  \n  ${jsonPretty} \t `;

  assert.equal(computeBackupSha256(objA), computeBackupSha256(objB));
  assert.equal(computeBackupSha256(objA), computeBackupSha256(jsonCompact));
  assert.equal(computeBackupSha256(objA), computeBackupSha256(jsonExtraSpaces));

  const dryObj = runPhase2DryRun(objA);
  const dryStr = runPhase2DryRun(jsonExtraSpaces);
  assert.equal(dryObj.sourceSha256, dryStr.sourceSha256);
  assert.equal(dryObj.workerLockKey, dryStr.workerLockKey);

  assert.notEqual(
    computeBackupSha256(objA),
    computeBackupSha256({ ...objA, version: 9 }),
    'Different payload content must produce different SHA-256'
  );
  assert.throws(() => computeBackupSha256('{bad json'), /malformed JSON/);
  assert.throws(() => computeBackupSha256('   '), /empty JSON string/);
  assert.throws(() => runPhase2DryRun('{bad json'), /malformed JSON/);
  console.log('PASS [8/10]: B2 SHA256 canonicalization & malformed JSON rejection verified.');

  // 9. Regression B3: Customer-Facing Catalog DTO vs Lawful Customer Invoice DTO Security
  const internalProdWithNested = {
    ...prod2!,
    costPriceNpr: 650,
    supplierName: 'Secret Mill',
    commissionRate: 15,
    variants: [
      {
        ...dryRunUnassigned.staged.variants[0]!,
        mrpNeedsReview: true,
        purchaseCostAmount: 650,
      },
    ],
  };

  const sanitizedCatalogDto = stripInternalProductFields(internalProdWithNested);
  const sanitizedExplicitDto = toCustomerCatalogProductDto(internalProdWithNested);
  const sanitizedList = toCustomerCatalogDtoList([internalProdWithNested]);
  const sanitizedVariant = toCustomerCatalogVariantDto(internalProdWithNested.variants[0]!);

  for (const dto of [sanitizedCatalogDto, sanitizedExplicitDto, sanitizedList[0]!]) {
    const serialized = JSON.stringify(dto);
    for (const forbidden of [
      'purchaseCostAmount',
      'purchaseCostNeedsReview',
      'costPriceNpr',
      'wholesalePriceNeedsReview',
      'gstRatePercent',
      'gstNeedsReview',
      'legacySnapshotJsonb',
      'mrpNeedsReview',
      'supplierName',
      'commissionRate',
    ]) {
      assert.equal(serialized.includes(forbidden), false, `Customer catalog DTO leaked ${forbidden}`);
    }
  }
  assert.equal('mrpNeedsReview' in sanitizedVariant, false);

  const invoiceDto = toCustomerInvoiceDto({
    invoiceNumber: 'INV-2026-0001',
    orderNumber: 'ORD-2026-0001',
    issuedAt: '2026-12-17T07:00:00.000Z',
    customerName: 'Partner Store',
    customerSerial: 'C-0001',
    customerGstNumber: '27ABCDE1234F1Z5',
    subtotalAmount: 10000,
    gstPercent: 12,
    gstAmount: 1200,
    grandTotalAmount: 11200,
    purchaseCostAmount: 5500, // internal cost must NOT appear in invoice DTO
    supplierName: 'Secret Mill',
    commissionPool: 1111,
    items: [
      {
        productId: 'p1',
        variantId: 'v1',
        sku: 'SHRT-001-M',
        productName: 'Cotton Shirt',
        size: 'M',
        color: 'White',
        unit: 'pcs',
        quantity: 10,
        unitPrice: 1000,
        hsnCode: '6205',
        gstRatePercent: 12,
        lineTaxAmount: 1200,
        lineTotal: 11200,
        purchaseCost: 550,
        gstNeedsReview: true,
      },
    ],
  });
  assert.equal(invoiceDto.gstPercent, 12, 'Lawful invoice GST percent must be preserved');
  assert.equal(invoiceDto.gstAmount, 1200, 'Lawful invoice GST amount must be preserved');
  assert.equal(invoiceDto.items[0]?.hsnCode, '6205');
  assert.equal(invoiceDto.items[0]?.gstRatePercent, 12);
  const serializedInv = JSON.stringify(invoiceDto);
  assert.equal(serializedInv.includes('purchaseCost'), false);
  assert.equal(serializedInv.includes('supplierName'), false);
  assert.equal(serializedInv.includes('commissionPool'), false);
  assert.equal(serializedInv.includes('gstNeedsReview'), false);
  console.log('PASS [9/10]: B3 customer catalog DTO isolation & lawful invoice GST separation verified.');

  // 10. Regression B4: Supplier Duplicate Detection (non-null code, null code, case/whitespace, different name w/ same code, existing DB)
  const b4DryRun = runPhase2DryRun(
    {
      version: 8,
      suppliers: [
        { id: 'sup-clean', code: 'SUP-OK', name: 'Varanasi Loom Works' },
        { id: 'sup-code-dup-1', code: 'SUP-99', name: 'Alpha Fabrics' },
        { id: 'sup-code-dup-2', code: ' sup-99 ', name: 'Beta Textiles' }, // same code, different names
        { id: 'sup-null-1', code: null, name: 'Jaipur Block Prints' },
        { id: 'sup-null-2', code: null, name: '  JAIPUR   block prints  ' }, // null code, same normalized name
        { id: 'sup-ex-code', code: 'ex-sup', name: 'Completely New Name' }, // matches existing DB code
        { id: 'sup-ex-name', code: null, name: '  existing mill ltd ' }, // matches existing DB name
      ],
    },
    {
      existingSnapshot: {
        suppliers: [{ id: 'pg-sup-1', code: 'EX-SUP', name: 'Existing Mill Ltd' }],
      },
    }
  );

  assert.deepEqual(
    b4DryRun.staged.suppliers.map((s) => s.id),
    ['sup-clean'],
    'Only the strictly unambiguous non-duplicate supplier may stage cleanly'
  );
  const b4Reasons = b4DryRun.conflicts
    .filter((c) => c.entityType === 'supplier')
    .map((c) => `${c.sourceRecordId}:${String(c.payloadJsonb.reason)}`);
  assert.ok(b4Reasons.includes('sup-code-dup-1:duplicate_supplier_code_different_names'));
  assert.ok(b4Reasons.includes('sup-code-dup-2:duplicate_supplier_code_different_names'));
  assert.ok(b4Reasons.includes('sup-null-1:duplicate_incoming_supplier_name'));
  assert.ok(b4Reasons.includes('sup-null-2:duplicate_incoming_supplier_name'));
  assert.ok(b4Reasons.includes('sup-ex-code:duplicate_supplier_code_different_names'));
  assert.ok(b4Reasons.includes('sup-ex-name:existing_supplier_name_conflict'));
  console.log('PASS [10/10]: B4 supplier normalized duplicate & existing DB conflict detection verified.');
  console.log('=== ALL PHASE 2 OFFLINE & REGRESSION CHECKS PASSED (10/10) ===');
}

main().catch((err) => {
  console.error('Phase 2 Offline Verification Failed:', err);
  process.exit(1);
});
