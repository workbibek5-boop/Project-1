/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vanguard Wholesale — PostgreSQL Schema (Drizzle ORM)
 *
 * Phase 1 Core Foundation tables:
 *   1. stores
 *   2. company_settings
 *   3. system_counters
 *   4. idempotency_keys
 *   5. audit_logs
 *
 * Phase 2 Operational Master, Store Inventory & Selective Import tables:
 *   6. categories
 *   7. products
 *   8. product_variants
 *   9. suppliers
 *   10. store_inventory
 *   11. stock_movements (append-only, canonical 8 movement types)
 *   12. import_batches
 *   13. import_batch_conflicts
 *
 * Standards:
 *   - Portable standard PostgreSQL 16+ types (Google Cloud SQL compatible)
 *   - Explicit currency_code (default 'INR') with numeric(14,2) / numeric(5,2)
 *   - Acyclic foreign keys with ON DELETE RESTRICT
 *   - Case-insensitive SKU uniqueness via lower(btrim(sku))
 *   - Zero auth, package-engine, order, or POS tables until respective phases
 */

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

// 1. Multi-Store Registry
export const stores = pgTable(
  'stores',
  {
    id: text('id').primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    name: text('name').notNull(),
    address: text('address'),
    gstPanNumber: varchar('gst_pan_number', { length: 64 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_stores_code').on(table.code),
    index('idx_stores_active').on(table.isActive),
  ]
);

// 2. Singleton Company & Tax Configuration
export const companySettings = pgTable(
  'company_settings',
  {
    id: text('id').primaryKey().default('main'),
    businessName: text('business_name').notNull(),
    tradingName: text('trading_name'),
    currencyCode: varchar('currency_code', { length: 3 }).notNull().default('INR'),
    defaultGstPercent: numeric('default_gst_percent', { precision: 5, scale: 2 })
      .notNull()
      .default('12.00'),
    defaultStoreId: text('default_store_id').references(() => stores.id, {
      onDelete: 'restrict',
    }),
    invoicePrefix: varchar('invoice_prefix', { length: 16 }).notNull().default('INV'),
    pendingReservationTtlMinutes: integer('pending_reservation_ttl_minutes')
      .notNull()
      .default(1440),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_company_settings_gst_range',
      sql`${table.defaultGstPercent} >= 0 AND ${table.defaultGstPercent} <= 100`
    ),
    check(
      'chk_company_settings_ttl_positive',
      sql`${table.pendingReservationTtlMinutes} > 0`
    ),
    check(
      'chk_company_settings_currency_iso',
      sql`char_length(${table.currencyCode}) = 3`
    ),
  ]
);

// 3. Transaction-Safe Scoped Sequential Counters
export const systemCounters = pgTable(
  'system_counters',
  {
    counterKey: text('counter_key').primaryKey(),
    prefix: varchar('prefix', { length: 32 }).notNull(),
    currentValue: integer('current_value').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_system_counters_non_negative', sql`${table.currentValue} >= 0`),
  ]
);

// 4. Scoped API Idempotency Ledger
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    endpoint: varchar('endpoint', { length: 128 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    responseStatus: integer('response_status'),
    responseBodyJsonb: jsonb('response_body_jsonb'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('uq_idempotency_actor_endpoint_key').on(
      table.actorId,
      table.endpoint,
      table.idempotencyKey
    ),
    index('idx_idempotency_expires').on(table.expiresAt),
    check(
      'chk_idempotency_status',
      sql`${table.status} IN ('in_progress', 'completed', 'failed')`
    ),
  ]
);

// 5. Append-Only Audit Trail
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id').references(() => stores.id, {
      onDelete: 'restrict',
    }),
    actorType: varchar('actor_type', { length: 24 }).notNull(),
    actorId: text('actor_id').notNull(),
    actorRole: varchar('actor_role', { length: 32 }).notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: text('entity_id').notNull(),
    beforeJsonb: jsonb('before_jsonb'),
    afterJsonb: jsonb('after_jsonb'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_entity').on(table.entityType, table.entityId, table.createdAt),
    index('idx_audit_store_time').on(table.storeId, table.createdAt),
  ]
);

export type StoreRow = typeof stores.$inferSelect;
export type NewStoreRow = typeof stores.$inferInsert;
export type CompanySettingsRow = typeof companySettings.$inferSelect;
export type SystemCounterRow = typeof systemCounters.$inferSelect;
export type IdempotencyKeyRow = typeof idempotencyKeys.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;

// ============================================================================
// PHASE 2: OPERATIONAL MASTER, STORE INVENTORY & SELECTIVE IMPORT TABLES
// ============================================================================

// 6. Product Categories
export const categories = pgTable(
  'categories',
  {
    id: text('id').primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: text('name').notNull(),
    department: text('department'),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_categories_code_norm').on(sql`lower(btrim(${table.code}))`),
    uniqueIndex('uq_categories_name_norm').on(sql`lower(btrim(${table.name}))`),
    check(
      'chk_categories_code_trimmed',
      sql`btrim(${table.code}) <> '' AND ${table.code} = btrim(${table.code})`
    ),
    check(
      'chk_categories_name_trimmed',
      sql`btrim(${table.name}) <> '' AND ${table.name} = btrim(${table.name})`
    ),
  ]
);

// 7. Products (Wholesale Catalog Master — INR; Admin verification gates)
export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    sku: varchar('sku', { length: 64 }).notNull(),
    barcode: varchar('barcode', { length: 64 }),
    name: text('name').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    brand: text('brand'),
    manufacturer: text('manufacturer'),
    unit: varchar('unit', { length: 24 }).notNull().default('pcs'),
    packSizePieces: integer('pack_size_pieces').notNull().default(1),
    currencyCode: varchar('currency_code', { length: 3 }).notNull().default('INR'),
    // Internal cost only — strictly never exposed via customer APIs
    purchaseCostAmount: numeric('purchase_cost_amount', { precision: 14, scale: 2 }),
    purchaseCostNeedsReview: boolean('purchase_cost_needs_review').notNull().default(true),
    wholesalePriceAmount: numeric('wholesale_price_amount', { precision: 14, scale: 2 }),
    wholesalePriceNeedsReview: boolean('wholesale_price_needs_review').notNull().default(true),
    // Nullable with NO default — never assume 12% GST on normal products
    gstRatePercent: numeric('gst_rate_percent', { precision: 5, scale: 2 }),
    gstNeedsReview: boolean('gst_needs_review').notNull().default(true),
    hsnCode: varchar('hsn_code', { length: 16 }),
    legacySnapshotJsonb: jsonb('legacy_snapshot_jsonb'),
    fabric: text('fabric'),
    designStyleCode: text('design_style_code'),
    collectionOccasion: text('collection_occasion'),
    imageUrl: text('image_url'),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_products_sku_norm').on(sql`lower(btrim(${table.sku}))`),
    index('idx_products_category').on(table.categoryId),
    index('idx_products_active').on(table.isActive),
    index('idx_products_review_flags').on(
      table.purchaseCostNeedsReview,
      table.wholesalePriceNeedsReview,
      table.gstNeedsReview
    ),
    check(
      'chk_products_sku_trimmed',
      sql`btrim(${table.sku}) <> '' AND ${table.sku} = btrim(${table.sku})`
    ),
    check(
      'chk_products_unit',
      sql`${table.unit} IN ('pcs', 'packs', 'cartons', 'metres', 'rolls')`
    ),
    check('chk_products_pack_size_pos', sql`${table.packSizePieces} > 0`),
    check('chk_products_currency_iso', sql`char_length(${table.currencyCode}) = 3`),
    check(
      'chk_products_purchase_cost_non_neg',
      sql`${table.purchaseCostAmount} IS NULL OR ${table.purchaseCostAmount} >= 0`
    ),
    check(
      'chk_products_purchase_cost_review',
      sql`${table.purchaseCostNeedsReview} = true OR ${table.purchaseCostAmount} IS NOT NULL`
    ),
    check(
      'chk_products_wholesale_price_non_neg',
      sql`${table.wholesalePriceAmount} IS NULL OR ${table.wholesalePriceAmount} >= 0`
    ),
    check(
      'chk_products_wholesale_price_review',
      sql`${table.wholesalePriceNeedsReview} = true OR ${table.wholesalePriceAmount} IS NOT NULL`
    ),
    check(
      'chk_products_gst_slab',
      sql`${table.gstRatePercent} IS NULL OR ${table.gstRatePercent} IN (0.00, 5.00, 12.00, 18.00, 28.00)`
    ),
    check(
      'chk_products_gst_review',
      sql`${table.gstNeedsReview} = true OR ${table.gstRatePercent} IS NOT NULL`
    ),
  ]
);

// 8. Product Variants (Metadata & MRP review only — zero stock quantities here)
export const productVariants = pgTable(
  'product_variants',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    sku: varchar('sku', { length: 64 }).notNull(),
    barcode: varchar('barcode', { length: 64 }),
    size: varchar('size', { length: 32 }).notNull(),
    color: varchar('color', { length: 48 }).notNull(),
    design: varchar('design', { length: 64 }),
    mrpAmount: numeric('mrp_amount', { precision: 14, scale: 2 }),
    mrpNeedsReview: boolean('mrp_needs_review').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_product_variants_sku_norm').on(sql`lower(btrim(${table.sku}))`),
    index('idx_product_variants_product').on(table.productId),
    index('idx_product_variants_mrp_review').on(table.mrpNeedsReview),
    check(
      'chk_product_variants_sku_trimmed',
      sql`btrim(${table.sku}) <> '' AND ${table.sku} = btrim(${table.sku})`
    ),
    check(
      'chk_product_variants_mrp_non_neg',
      sql`${table.mrpAmount} IS NULL OR ${table.mrpAmount} >= 0`
    ),
    check(
      'chk_product_variants_mrp_review',
      sql`${table.mrpNeedsReview} = true OR ${table.mrpAmount} IS NOT NULL`
    ),
  ]
);

// 9. Suppliers Directory (Directory only — zero historical purchases/payments imported)
export const suppliers = pgTable(
  'suppliers',
  {
    id: text('id').primaryKey(),
    code: varchar('code', { length: 64 }),
    name: text('name').notNull(),
    contactPerson: text('contact_person'),
    phone: varchar('phone', { length: 32 }),
    email: varchar('email', { length: 128 }),
    gstNumber: varchar('gst_number', { length: 32 }),
    city: text('city'),
    address: text('address'),
    supplierCategory: text('supplier_category'),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_suppliers_code_norm')
      .on(sql`lower(btrim(${table.code}))`)
      .where(sql`${table.code} IS NOT NULL`),
    index('idx_suppliers_name').on(table.name),
    index('idx_suppliers_active').on(table.isActive),
    check('chk_suppliers_name_non_empty', sql`btrim(${table.name}) <> ''`),
    check(
      'chk_suppliers_code_trimmed',
      sql`${table.code} IS NULL OR (btrim(${table.code}) <> '' AND ${table.code} = btrim(${table.code}))`
    ),
  ]
);

// 10. Store Inventory (Authoritative store-scoped stock with optimistic concurrency version)
export const storeInventory = pgTable(
  'store_inventory',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'restrict' }),
    variantId: text('variant_id')
      .notNull()
      .references(() => productVariants.id, { onDelete: 'restrict' }),
    onHandQty: integer('on_hand_qty').notNull().default(0),
    reservedQty: integer('reserved_qty').notNull().default(0),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(15),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_store_inventory_store_variant').on(table.storeId, table.variantId),
    index('idx_store_inventory_variant').on(table.variantId),
    check('chk_store_inventory_on_hand_non_neg', sql`${table.onHandQty} >= 0`),
    check('chk_store_inventory_reserved_non_neg', sql`${table.reservedQty} >= 0`),
    check(
      'chk_store_inventory_reserved_lte_on_hand',
      sql`${table.reservedQty} <= ${table.onHandQty}`
    ),
    check('chk_store_inventory_threshold_non_neg', sql`${table.lowStockThreshold} >= 0`),
    check('chk_store_inventory_version_pos', sql`${table.version} >= 1`),
  ]
);

// 11. Stock Movements (Append-only ledger; protected by SQL CHECKs + triggers + REVOKE)
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'restrict' }),
    variantId: text('variant_id')
      .notNull()
      .references(() => productVariants.id, { onDelete: 'restrict' }),
    movementType: varchar('movement_type', { length: 24 }).notNull(),
    onHandDelta: integer('on_hand_delta').notNull(),
    reservedDelta: integer('reserved_delta').notNull(),
    onHandBefore: integer('on_hand_before').notNull(),
    onHandAfter: integer('on_hand_after').notNull(),
    reservedBefore: integer('reserved_before').notNull(),
    reservedAfter: integer('reserved_after').notNull(),
    referenceType: varchar('reference_type', { length: 32 }).notNull(),
    referenceId: text('reference_id').notNull(),
    reason: text('reason').notNull(),
    performedBy: text('performed_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_stock_movements_store_variant').on(table.storeId, table.variantId, table.createdAt),
    index('idx_stock_movements_ref').on(table.referenceType, table.referenceId),
    check(
      'chk_stock_movements_type',
      sql`${table.movementType} IN ('opening_import', 'purchase', 'cash_sale', 'order_reserve', 'order_release', 'order_dispatch', 'damaged', 'adjustment')`
    ),
    check(
      'chk_stock_movements_non_negative',
      sql`${table.onHandBefore} >= 0 AND ${table.onHandAfter} >= 0 AND ${table.reservedBefore} >= 0 AND ${table.reservedAfter} >= 0`
    ),
    check(
      'chk_stock_movements_reserved_lte_on_hand',
      sql`${table.reservedBefore} <= ${table.onHandBefore} AND ${table.reservedAfter} <= ${table.onHandAfter}`
    ),
    check(
      'chk_stock_movements_math',
      sql`${table.onHandAfter} = ${table.onHandBefore} + ${table.onHandDelta} AND ${table.reservedAfter} = ${table.reservedBefore} + ${table.reservedDelta}`
    ),
    check(
      'chk_stock_movements_non_zero_delta',
      sql`${table.onHandDelta} <> 0 OR ${table.reservedDelta} <> 0`
    ),
    check(
      'chk_stock_movements_type_deltas',
      sql`(${table.movementType} IN ('opening_import', 'purchase') AND ${table.onHandDelta} > 0 AND ${table.reservedDelta} = 0) OR (${table.movementType} IN ('cash_sale', 'damaged') AND ${table.onHandDelta} < 0 AND ${table.reservedDelta} = 0) OR (${table.movementType} = 'order_reserve' AND ${table.onHandDelta} = 0 AND ${table.reservedDelta} > 0) OR (${table.movementType} = 'order_release' AND ${table.onHandDelta} = 0 AND ${table.reservedDelta} < 0) OR (${table.movementType} = 'order_dispatch' AND ${table.onHandDelta} < 0 AND ${table.reservedDelta} = ${table.onHandDelta}) OR (${table.movementType} = 'adjustment' AND ${table.onHandDelta} <> 0 AND ${table.reservedDelta} = 0)`
    ),
  ]
);

// 12. Import Batches (SHA-256 commit idempotency + worker lease + Admin store approval)
export const importBatches = pgTable(
  'import_batches',
  {
    id: text('id').primaryKey(),
    sourceBackupVersion: integer('source_backup_version').notNull(),
    sourceExportDate: timestamp('source_export_date', { withTimezone: true }),
    sourceSha256: char('source_sha256', { length: 64 }).notNull(),
    importMode: varchar('import_mode', { length: 16 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    targetStoreId: text('target_store_id').references(() => stores.id, {
      onDelete: 'restrict',
    }),
    targetStoreApprovedBy: text('target_store_approved_by'),
    targetStoreApprovedAt: timestamp('target_store_approved_at', { withTimezone: true }),
    workerLockKey: bigint('worker_lock_key', { mode: 'bigint' }),
    workerInstanceId: text('worker_instance_id'),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    importedBy: text('imported_by').notNull(),
    conflictCount: integer('conflict_count').notNull().default(0),
    summaryJsonb: jsonb('summary_jsonb')
      .notNull()
      .default(sql`'{}'::jsonb`),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('uq_import_batches_active_commit_sha')
      .on(table.sourceSha256)
      .where(sql`${table.importMode} = 'commit' AND ${table.status} <> 'failed'`),
    index('idx_import_batches_sha_mode').on(table.sourceSha256, table.importMode),
    index('idx_import_batches_status').on(table.status, table.createdAt),
    check('chk_import_batches_mode', sql`${table.importMode} IN ('dry_run', 'commit')`),
    check(
      'chk_import_batches_status',
      sql`${table.status} IN ('pending', 'dry_run_completed', 'conflicts_blocked', 'completed', 'failed')`
    ),
    check('chk_import_batches_conflict_non_neg', sql`${table.conflictCount} >= 0`),
    check(
      'chk_import_batches_store_approval',
      sql`${table.importMode} <> 'commit' OR ${table.targetStoreId} IS NULL OR (${table.targetStoreApprovedBy} IS NOT NULL AND ${table.targetStoreApprovedAt} IS NOT NULL)`
    ),
  ]
);

// 13. Import Batch Conflicts (Manual Admin resolution queue — zero silent auto-renames/merges)
export const importBatchConflicts = pgTable(
  'import_batch_conflicts',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => importBatches.id, { onDelete: 'restrict' }),
    entityType: varchar('entity_type', { length: 32 }).notNull(),
    sourceRecordId: text('source_record_id').notNull(),
    conflictKey: text('conflict_key').notNull(),
    conflictType: varchar('conflict_type', { length: 48 }).notNull(),
    payloadJsonb: jsonb('payload_jsonb').notNull(),
    status: varchar('status', { length: 24 }).notNull().default('pending'),
    resolutionPayloadJsonb: jsonb('resolution_payload_jsonb'),
    resolutionNote: text('resolution_note'),
    resolvedBy: text('resolved_by'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_import_batch_conflict_dedup').on(
      table.batchId,
      table.entityType,
      table.conflictType,
      table.sourceRecordId,
      table.conflictKey
    ),
    index('idx_import_conflicts_batch_status').on(table.batchId, table.status),
    index('idx_import_conflicts_key').on(table.conflictKey),
    check(
      'chk_import_conflicts_entity_type',
      sql`${table.entityType} IN ('category', 'product', 'product_variant', 'supplier', 'store_inventory')`
    ),
    check(
      'chk_import_conflicts_type',
      sql`${table.conflictType} IN ('missing_or_invalid_sku', 'duplicate_product_sku', 'duplicate_variant_sku', 'missing_category', 'missing_store_assignment', 'negative_or_invalid_stock', 'missing_or_ambiguous_purchase_cost', 'unverified_wholesale_price', 'missing_or_invalid_gst_rate', 'invalid_supplier_record')`
    ),
    check(
      'chk_import_conflicts_status',
      sql`${table.status} IN ('pending', 'resolved_skip', 'resolved_manual', 'requeued')`
    ),
    check(
      'chk_import_conflicts_resolution_audit',
      sql`${table.status} NOT IN ('resolved_skip', 'resolved_manual') OR (${table.resolvedBy} IS NOT NULL AND ${table.resolvedAt} IS NOT NULL)`
    ),
  ]
);

export type CategoryRow = typeof categories.$inferSelect;
export type NewCategoryRow = typeof categories.$inferInsert;
export type ProductRow = typeof products.$inferSelect;
export type NewProductRow = typeof products.$inferInsert;
export type ProductVariantRow = typeof productVariants.$inferSelect;
export type NewProductVariantRow = typeof productVariants.$inferInsert;
export type SupplierRow = typeof suppliers.$inferSelect;
export type NewSupplierRow = typeof suppliers.$inferInsert;
export type StoreInventoryRow = typeof storeInventory.$inferSelect;
export type StockMovementRow = typeof stockMovements.$inferSelect;
export type NewStockMovementRow = typeof stockMovements.$inferInsert;
export type ImportBatchRow = typeof importBatches.$inferSelect;
export type ImportBatchConflictRow = typeof importBatchConflicts.$inferSelect;

// ============================================================================
// PHASE 3: AUTHORITATIVE SERVER AUTH, SESSIONS, ORDERS & PACKAGE LIMIT TABLES
// ============================================================================

// 14. Unified Server-Verified Accounts (Customers, Employees & Admins)
export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userNumber: varchar('user_number', { length: 64 }).notNull(),
    employeeId: varchar('employee_id', { length: 64 }),
    username: varchar('username', { length: 64 }),
    role: varchar('role', { length: 16 }).notNull().default('customer'),
    adminRoleCode: varchar('admin_role_code', { length: 40 }),
    permissionsJsonb: jsonb('permissions_jsonb').notNull().default(sql`'[]'::jsonb`),
    fullName: text('full_name').notNull(),
    businessName: text('business_name'),
    department: varchar('department', { length: 120 }),
    employeeRole: varchar('employee_role', { length: 120 }),
    phone: varchar('phone', { length: 32 }).notNull(),
    email: varchar('email', { length: 128 }),
    address: text('address'),
    city: varchar('city', { length: 120 }),
    state: varchar('state', { length: 120 }),
    postalCode: varchar('postal_code', { length: 24 }),
    alternatePhone: varchar('alternate_phone', { length: 32 }),
    nomineeName: text('nominee_name'),
    profileCompletedAt: timestamp('profile_completed_at', { withTimezone: true }),
    packageCategory: varchar('package_category', { length: 8 }).notNull().default('C'),
    pricingCategory: varchar('pricing_category', { length: 8 }).notNull().default('cat1'),
    treeLineHeadCode: varchar('tree_line_head_code', { length: 64 }),
    treeLineAlphabet: varchar('tree_line_alphabet', { length: 8 }),
    paymentVerified: boolean('payment_verified').notNull().default(false),
    paymentVerifiedAt: timestamp('payment_verified_at', { withTimezone: true }),
    paymentVerifiedBy: text('payment_verified_by'),
    paymentReference: text('payment_reference'),
    // Server-verified PHC scrypt hash only (never plaintext, never raw browser SHA-256)
    passwordHash: text('password_hash'),
    passwordUpdatedAt: timestamp('password_updated_at', { withTimezone: true }),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    tempPasswordExpiresAt: timestamp('temp_password_expires_at', { withTimezone: true }),
    tempPasswordUsedAt: timestamp('temp_password_used_at', { withTimezone: true }),
    // Set true for imported legacy browser accounts until user completes server re-verification
    legacyMigrationRequired: boolean('legacy_migration_required').notNull().default(false),
    activationCodeHash: text('activation_code_hash'),
    activationExpiresAt: timestamp('activation_expires_at', { withTimezone: true }),
    status: varchar('status', { length: 36 }).notNull().default('pending_activation'),
    approvalStatus: varchar('approval_status', { length: 16 }).notNull().default('pending'),
    isArchived: boolean('is_archived').notNull().default(false),
    createdBy: text('created_by'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_accounts_user_number_norm').on(sql`upper(btrim(${table.userNumber}))`),
    uniqueIndex('uq_accounts_employee_id_norm')
      .on(sql`upper(btrim(${table.employeeId}))`)
      .where(sql`${table.employeeId} IS NOT NULL`),
    uniqueIndex('uq_accounts_username_norm')
      .on(sql`lower(btrim(${table.username}))`)
      .where(sql`${table.username} IS NOT NULL`),
    index('idx_accounts_role_status').on(table.role, table.status),
    index('idx_accounts_payment_verified').on(table.paymentVerified),
    index('idx_accounts_must_change_password').on(table.mustChangePassword),
    index('idx_accounts_profile_completed')
      .on(table.profileCompletedAt)
      .where(sql`${table.role} = 'customer'`),
    index('idx_accounts_temp_pwd_expires')
      .on(table.tempPasswordExpiresAt)
      .where(sql`${table.tempPasswordExpiresAt} IS NOT NULL`),
    check('chk_accounts_role', sql`${table.role} IN ('customer', 'admin', 'employee')`),
    check('chk_accounts_package_cat', sql`${table.packageCategory} IN ('C', 'B', 'F')`),
    check('chk_accounts_pricing_cat', sql`${table.pricingCategory} IN ('cat1', 'cat2', 'cat3')`),
    check(
      'chk_accounts_status',
      sql`${table.status} IN ('pending_activation', 'active_pending_password_change', 'active', 'inactive', 'suspended', 'rejected', 'archived')`
    ),
    check(
      'chk_accounts_approval_status',
      sql`${table.approvalStatus} IN ('pending', 'approved', 'rejected')`
    ),
  ]
);

// 15. Server-Managed Sessions (stores only SHA-256 hash of opaque random token)
export const authSessions = pgTable(
  'auth_sessions',
  {
    id: text('id').primaryKey(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    role: varchar('role', { length: 16 }).notNull(),
    csrfTokenHash: char('csrf_token_hash', { length: 64 }).notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_auth_sessions_token_hash').on(table.tokenHash),
    index('idx_auth_sessions_account').on(table.accountId, table.revokedAt),
    index('idx_auth_sessions_expires').on(table.expiresAt),
    check('chk_auth_sessions_role', sql`${table.role} IN ('customer', 'admin', 'employee')`),
  ]
);

// 16. Persistent Login & Password Setup Rate-Limit Buckets
export const authRateLimits = pgTable(
  'auth_rate_limits',
  {
    bucketKey: text('bucket_key').primaryKey(),
    attemptCount: integer('attempt_count').notNull().default(0),
    windowStartedAt: timestamp('window_started_at', { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_auth_rate_limits_locked').on(table.lockedUntil),
    check('chk_auth_rate_limits_count_non_neg', sql`${table.attemptCount} >= 0`),
  ]
);

// 17. Trusted Server-Side Category Pricing Tiers per Product
export const productCategoryPrices = pgTable(
  'product_category_prices',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    pricingCategory: varchar('pricing_category', { length: 8 }).notNull(),
    unitPriceAmount: numeric('unit_price_amount', { precision: 14, scale: 2 }).notNull(),
    gstRatePercent: numeric('gst_rate_percent', { precision: 5, scale: 2 }),
    maxOrderQuantity: integer('max_order_quantity'),
    purchaseLimitCapAmount: numeric('purchase_limit_cap_amount', { precision: 14, scale: 2 }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_product_cat_price').on(table.productId, table.pricingCategory),
    check('chk_pcp_pricing_cat', sql`${table.pricingCategory} IN ('cat1', 'cat2', 'cat3')`),
    check('chk_pcp_unit_price_non_neg', sql`${table.unitPriceAmount} >= 0`),
    check(
      'chk_pcp_gst_range',
      sql`${table.gstRatePercent} IS NULL OR (${table.gstRatePercent} >= 0 AND ${table.gstRatePercent} <= 100)`
    ),
    check(
      'chk_pcp_max_qty_pos',
      sql`${table.maxOrderQuantity} IS NULL OR ${table.maxOrderQuantity} > 0`
    ),
  ]
);

// 18. Authoritative Single Package Limit Ledger (One row per account + package)
export const customerEntitlements = pgTable(
  'customer_entitlements',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    packageCategory: varchar('package_category', { length: 8 }).notNull(),
    currencyCode: varchar('currency_code', { length: 3 }).notNull().default('INR'),
    approvedLimitAmount: numeric('approved_limit_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    usedAmount: numeric('used_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    reservedAmount: numeric('reserved_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    maxTotalQuantity: integer('max_total_quantity'),
    usedQuantity: integer('used_quantity').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    validFrom: timestamp('valid_from', { withTimezone: true }),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    renewalPeriod: varchar('renewal_period', { length: 16 }).notNull().default('none'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_customer_entitlements_account_pkg').on(table.accountId, table.packageCategory),
    index('idx_customer_entitlements_account').on(table.accountId),
    check('chk_ent_package_cat', sql`${table.packageCategory} IN ('C', 'B', 'F')`),
    check('chk_ent_non_neg_amounts', sql`${table.approvedLimitAmount} >= 0 AND ${table.usedAmount} >= 0 AND ${table.reservedAmount} >= 0`),
    check(
      'chk_ent_within_approved_limit',
      sql`${table.approvedLimitAmount} = 0 OR (${table.usedAmount} + ${table.reservedAmount} <= ${table.approvedLimitAmount})`
    ),
    check('chk_ent_non_neg_qty', sql`${table.usedQuantity} >= 0 AND ${table.reservedQuantity} >= 0`),
    check(
      'chk_ent_within_qty_limit',
      sql`${table.maxTotalQuantity} IS NULL OR (${table.usedQuantity} + ${table.reservedQuantity} <= ${table.maxTotalQuantity})`
    ),
    check('chk_ent_version_pos', sql`${table.version} >= 1`),
    check(
      'chk_ent_renewal_period',
      sql`${table.renewalPeriod} IN ('monthly', 'quarterly', 'annual', 'none')`
    ),
  ]
);

// 19. Authoritative Server-Side Central Orders
export const centralOrders = pgTable(
  'central_orders',
  {
    id: text('id').primaryKey(),
    orderNumber: varchar('order_number', { length: 64 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    packageCategory: varchar('package_category', { length: 8 }).notNull(),
    pricingCategory: varchar('pricing_category', { length: 8 }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('Pending'),
    currencyCode: varchar('currency_code', { length: 3 }).notNull().default('INR'),
    subtotalAmount: numeric('subtotal_amount', { precision: 14, scale: 2 }).notNull(),
    gstAmount: numeric('gst_amount', { precision: 14, scale: 2 }).notNull(),
    grandTotalAmount: numeric('grand_total_amount', { precision: 14, scale: 2 }).notNull(),
    reservedAmount: numeric('reserved_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    dispatchedAmount: numeric('dispatched_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    dispatchedQuantity: integer('dispatched_quantity').notNull().default(0),
    shippingAddress: text('shipping_address').notNull(),
    contactPhone: varchar('contact_phone', { length: 32 }).notNull(),
    customerNotes: text('customer_notes'),
    rejectionReason: text('rejection_reason'),
    closedReason: text('closed_reason'),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_central_orders_number').on(table.orderNumber),
    uniqueIndex('uq_central_orders_account_idem')
      .on(table.accountId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index('idx_central_orders_account_status').on(table.accountId, table.status, table.createdAt),
    check(
      'chk_central_orders_status',
      sql`${table.status} IN ('Pending', 'Approved', 'Partially Dispatched', 'Dispatched', 'Closed', 'Rejected', 'Cancelled')`
    ),
    check(
      'chk_central_orders_amounts_non_neg',
      sql`${table.subtotalAmount} >= 0 AND ${table.gstAmount} >= 0 AND ${table.grandTotalAmount} >= 0 AND ${table.reservedAmount} >= 0 AND ${table.dispatchedAmount} >= 0`
    ),
    check(
      'chk_central_orders_qty_non_neg',
      sql`${table.reservedQuantity} >= 0 AND ${table.dispatchedQuantity} >= 0`
    ),
  ]
);

// 20. Server-Verified Order Line Items
export const centralOrderItems = pgTable(
  'central_order_items',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => centralOrders.id, { onDelete: 'restrict' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'restrict' }),
    sku: varchar('sku', { length: 64 }).notNull(),
    productName: text('product_name').notNull(),
    size: varchar('size', { length: 32 }).notNull(),
    color: varchar('color', { length: 48 }).notNull(),
    requestedQty: integer('requested_qty').notNull(),
    approvedQty: integer('approved_qty').notNull().default(0),
    dispatchedQty: integer('dispatched_qty').notNull().default(0),
    unitPriceAmount: numeric('unit_price_amount', { precision: 14, scale: 2 }).notNull(),
    gstRatePercent: numeric('gst_rate_percent', { precision: 5, scale: 2 }).notNull(),
    lineSubtotalAmount: numeric('line_subtotal_amount', { precision: 14, scale: 2 }).notNull(),
    lineGstAmount: numeric('line_gst_amount', { precision: 14, scale: 2 }).notNull(),
    lineTotalAmount: numeric('line_total_amount', { precision: 14, scale: 2 }).notNull(),
  },
  (table) => [
    index('idx_central_order_items_order').on(table.orderId),
    check('chk_coi_req_qty_pos', sql`${table.requestedQty} > 0`),
    check('chk_coi_approved_qty_non_neg', sql`${table.approvedQty} >= 0`),
    check('chk_coi_dispatched_qty_non_neg', sql`${table.dispatchedQty} >= 0`),
    check(
      'chk_coi_amounts_non_neg',
      sql`${table.unitPriceAmount} >= 0 AND ${table.lineSubtotalAmount} >= 0 AND ${table.lineGstAmount} >= 0 AND ${table.lineTotalAmount} >= 0`
    ),
  ]
);

// 21. Append-Only Package Limit Event Ledger (immutable via SQL trigger + REVOKE)
export const packageLimitEvents = pgTable(
  'package_limit_events',
  {
    id: text('id').primaryKey(),
    entitlementId: text('entitlement_id')
      .notNull()
      .references(() => customerEntitlements.id, { onDelete: 'restrict' }),
    orderId: text('order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    eventType: varchar('event_type', { length: 32 }).notNull(),
    amountInvolved: numeric('amount_involved', { precision: 14, scale: 2 }).notNull(),
    qtyInvolved: integer('qty_involved').notNull().default(0),
    prevApprovedAmount: numeric('prev_approved_amount', { precision: 14, scale: 2 }).notNull(),
    prevUsedAmount: numeric('prev_used_amount', { precision: 14, scale: 2 }).notNull(),
    prevReservedAmount: numeric('prev_reserved_amount', { precision: 14, scale: 2 }).notNull(),
    newApprovedAmount: numeric('new_approved_amount', { precision: 14, scale: 2 }).notNull(),
    newUsedAmount: numeric('new_used_amount', { precision: 14, scale: 2 }).notNull(),
    newReservedAmount: numeric('new_reserved_amount', { precision: 14, scale: 2 }).notNull(),
    actorId: text('actor_id').notNull(),
    actorRole: varchar('actor_role', { length: 16 }).notNull(),
    referenceId: text('reference_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_pkg_limit_events_account').on(table.accountId, table.createdAt),
    index('idx_pkg_limit_events_order').on(table.orderId),
    check(
      'chk_pkg_limit_events_type',
      sql`${table.eventType} IN ('LIMIT_CONFIGURED', 'LIMIT_RESERVED', 'LIMIT_ADJUSTED', 'LIMIT_RELEASED', 'LIMIT_DEDUCTED', 'LIMIT_PARTIAL_DISPATCHED', 'LIMIT_REMAINING_CLOSED')`
    ),
    check('chk_pkg_limit_events_non_neg_amt', sql`${table.amountInvolved} >= 0`),
    check('chk_pkg_limit_events_actor_role', sql`${table.actorRole} IN ('customer', 'admin', 'system')`),
  ]
);

export type AccountRow = typeof accounts.$inferSelect;
export type AuthSessionRow = typeof authSessions.$inferSelect;
export type CustomerEntitlementRow = typeof customerEntitlements.$inferSelect;
export type CentralOrderRow = typeof centralOrders.$inferSelect;
export type CentralOrderItemRow = typeof centralOrderItems.$inferSelect;
export type PackageLimitEventRow = typeof packageLimitEvents.$inferSelect;

// ============================================================================
// PHASE 4 (MIGRATION 0007): MATRIX-ONLY COMPENSATION, GPG, PREMIUM & LEDGER
// All amounts stored in BIGINT integer paise (1 INR = 100 paise)
// ============================================================================

export const packageRuleVersions = pgTable(
  'package_rule_versions',
  {
    id: text('id').primaryKey(),
    packageCode: varchar('package_code', { length: 4 }).notNull(),
    version: integer('version').notNull().default(1),
    effectiveDate: varchar('effective_date', { length: 10 }).notNull(),
    basePricePaise: bigint('base_price_paise', { mode: 'bigint' }).notNull(),
    productAllocationPaise: bigint('product_allocation_paise', { mode: 'bigint' }).notNull(),
    rapidMoneyPaise: bigint('rapid_money_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    rapidMoneyEligible: boolean('rapid_money_eligible').notNull().default(false),
    directUplinePaise: bigint('direct_upline_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    matrixPoolPaise: bigint('matrix_pool_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    companyProfitPaise: bigint('company_profit_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    unallocatedHoldPaise: bigint('unallocated_hold_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    gstPercentBps: integer('gst_percent_bps').notNull().default(0),
    gstConfirmationStatus: varchar('gst_confirmation_status', { length: 24 })
      .notNull()
      .default('pending_confirmation'),
    matrixEligible: boolean('matrix_eligible').notNull().default(false),
    commissionLockedUntilPremium: boolean('commission_locked_until_premium').notNull().default(false),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_prv_code_version').on(table.packageCode, table.version)]
);

export const matrixTreesTable = pgTable('matrix_trees', {
  id: text('id').primaryKey(),
  treeName: text('tree_name').notNull(),
  matrixType: varchar('matrix_type', { length: 32 }).notNull().default('quad_matrix'),
  positionsPerParent: integer('positions_per_parent').notNull().default(4),
  maxDepth: integer('max_depth').notNull().default(8),
  eligibleCategoriesJsonb: jsonb('eligible_categories_jsonb')
    .notNull()
    .default(sql`'["C","B"]'::jsonb`),
  headAccountId: text('head_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
  environment: varchar('environment', { length: 16 }).notNull().default('production'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matrixPlacementsTable = pgTable(
  'matrix_placements',
  {
    id: text('id').primaryKey(),
    treeId: text('tree_id')
      .notNull()
      .references(() => matrixTreesTable.id, { onDelete: 'restrict' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    parentAccountId: text('parent_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    sponsorAccountId: text('sponsor_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    positionIndex: integer('position_index').notNull().default(1),
    depth: integer('depth').notNull().default(0),
    branchPath: text('branch_path').notNull(),
    isEligible: boolean('is_eligible').notNull().default(true),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    placedBy: text('placed_by').notNull(),
    placedAt: timestamp('placed_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_mp_tree_account').on(table.treeId, table.accountId),
    index('idx_mp_tree_parent').on(table.treeId, table.parentAccountId),
    index('idx_mp_sponsor').on(table.sponsorAccountId),
  ]
);

export const premiumQualifications = pgTable(
  'premium_qualifications',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    originalPackageCode: varchar('original_package_code', { length: 4 }).notNull(),
    isPremium: boolean('is_premium').notNull().default(false),
    verifiedDirectCCount: integer('verified_direct_c_count').notNull().default(0),
    qualifyingDirectCIdsJsonb: jsonb('qualifying_direct_c_ids_jsonb')
      .notNull()
      .default(sql`'[]'::jsonb`),
    startingBvRateBps: integer('starting_bv_rate_bps').notNull().default(500),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    qualifiedAt: timestamp('qualified_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_pq_account').on(table.accountId),
    uniqueIndex('uq_pq_idempotency').on(table.idempotencyKey),
  ]
);

export const monthlyGpgEvaluations = pgTable(
  'monthly_gpg_evaluations',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    teamTargetPaise: bigint('team_target_paise', { mode: 'bigint' }).notNull().default(sql`450000`),
    personalTargetPaise: bigint('personal_target_paise', { mode: 'bigint' }).notNull().default(sql`250000`),
    teamGpgPaise: bigint('team_gpg_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    personalGpgPaise: bigint('personal_gpg_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    isQualified: boolean('is_qualified').notNull().default(false),
    qualifiedBy: varchar('qualified_by', { length: 24 }),
    rule5221Status: varchar('rule_5221_status', { length: 24 }).notNull().default('pending_confirmation'),
    dubaiStatus: varchar('dubai_status', { length: 24 }).notNull().default('pending_confirmation'),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_mge_account_month').on(table.accountId, table.monthKey)]
);

export const commissionLedgerEntries = pgTable(
  'commission_ledger_entries',
  {
    id: text('id').primaryKey(),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    entryType: varchar('entry_type', { length: 32 }).notNull(),
    treeId: text('tree_id').references(() => matrixTreesTable.id, { onDelete: 'restrict' }),
    sourceAllocationId: text('source_allocation_id'),
    sourceAccountId: text('source_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    recipientAccountId: text('recipient_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    matrixLevel: integer('matrix_level'),
    presenceStatus: varchar('presence_status', { length: 16 }),
    reallocatedFromAccountId: text('reallocated_from_account_id').references(() => accounts.id, {
      onDelete: 'restrict',
    }),
    reallocationReason: text('reallocation_reason'),
    grossPaise: bigint('gross_paise', { mode: 'bigint' }).notNull(),
    tdsRateBps: integer('tds_rate_bps').notNull().default(0),
    tdsPaise: bigint('tds_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    netPaise: bigint('net_paise', { mode: 'bigint' }).notNull(),
    visibilityStatus: varchar('visibility_status', { length: 24 }).notNull(),
    blockedReason: text('blocked_reason'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    ruleVersion: integer('rule_version').notNull().default(1),
    createdBy: text('created_by').notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_cle_idempotency').on(table.idempotencyKey),
    index('idx_cle_recipient_month').on(table.recipientAccountId, table.monthKey),
    index('idx_cle_source_alloc').on(table.sourceAllocationId),
  ]
);

export const legacyBinaryNodesArchive = pgTable('legacy_binary_nodes_archive', {
  id: text('id').primaryKey(),
  accountId: text('account_id'),
  payloadJsonb: jsonb('payload_jsonb').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
});

export const legacyBinaryMatchLogsArchive = pgTable('legacy_binary_match_logs_archive', {
  id: text('id').primaryKey(),
  packageAllocationId: text('package_allocation_id'),
  payloadJsonb: jsonb('payload_jsonb').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// PHASE 5 (MIGRATION 0008): FINAL SYSTEM INTEGRATION
// ============================================================================

export const packagePurchaseAllocations = pgTable(
  'package_purchase_allocations',
  {
    id: text('id').primaryKey(),
    allocationNumber: varchar('allocation_number', { length: 64 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    sponsorAccountId: text('sponsor_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    matrixParentAccountId: text('matrix_parent_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    treeId: text('tree_id')
      .notNull()
      .references(() => matrixTreesTable.id, { onDelete: 'restrict' }),
    packageCode: varchar('package_code', { length: 4 }).notNull(),
    basePricePaise: bigint('base_price_paise', { mode: 'bigint' }).notNull(),
    gstPercentBps: integer('gst_percent_bps').notNull().default(0),
    gstAmountPaise: bigint('gst_amount_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    grossInvoicePaise: bigint('gross_invoice_paise', { mode: 'bigint' }).notNull(),
    productAllocationPaise: bigint('product_allocation_paise', { mode: 'bigint' }).notNull(),
    rapidMoneyPaise: bigint('rapid_money_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    directUplinePaise: bigint('direct_upline_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    matrixPoolPaise: bigint('matrix_pool_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    companyProfitPaise: bigint('company_profit_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    unallocatedHoldPaise: bigint('unallocated_hold_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    eligibleBvPaise: bigint('eligible_bv_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    paymentVerified: boolean('payment_verified').notNull().default(false),
    paymentReference: text('payment_reference'),
    status: varchar('status', { length: 24 }).notNull().default('paid'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    blockedComponentsJsonb: jsonb('blocked_components_jsonb')
      .notNull()
      .default(sql`'[]'::jsonb`),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    refundedBy: text('refunded_by'),
    refundReason: text('refund_reason'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_ppa_idempotency').on(table.idempotencyKey),
    uniqueIndex('uq_ppa_env_number').on(table.environment, table.allocationNumber),
    index('idx_ppa_env_account').on(table.environment, table.accountId, table.monthKey),
    index('idx_ppa_env_sponsor').on(table.environment, table.sponsorAccountId),
  ]
);

export const matrixLevelRulesConfig = pgTable(
  'matrix_level_rules_config',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    treeId: text('tree_id')
      .notNull()
      .references(() => matrixTreesTable.id, { onDelete: 'restrict' }),
    packageCode: varchar('package_code', { length: 4 }).notNull(),
    levelRatesBpsJsonb: jsonb('level_rates_bps_jsonb')
      .notNull()
      .default(sql`'[]'::jsonb`),
    tdsRateBps: integer('tds_rate_bps').notNull().default(0),
    approvalStatus: varchar('approval_status', { length: 24 }).notNull().default('pending_confirmation'),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_mlrc_env_tree_pkg').on(table.environment, table.treeId, table.packageCode),
  ]
);

export const batchImportJobs = pgTable(
  'batch_import_jobs',
  {
    id: text('id').primaryKey(),
    batchCode: varchar('batch_code', { length: 64 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    treeId: text('tree_id').references(() => matrixTreesTable.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 24 }).notNull().default('validated'),
    requestedCount: integer('requested_count').notNull().default(0),
    validatedCount: integer('validated_count').notNull().default(0),
    committedCount: integer('committed_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    reportJsonb: jsonb('report_jsonb').notNull().default(sql`'{}'::jsonb`),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    committedAt: timestamp('committed_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('uq_bij_env_batch_code').on(table.environment, table.batchCode)]
);

export const historicalBackups = pgTable('historical_backups', {
  id: text('id').primaryKey(),
  environment: varchar('environment', { length: 16 }).notNull().default('production'),
  reason: text('reason').notNull(),
  summaryJsonb: jsonb('summary_jsonb').notNull().default(sql`'{}'::jsonb`),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// PHASE 5 (MIGRATION 0009): UNIFIED MODERNIZATION TABLES
// ============================================================================

export const gpgRenewalConfig = pgTable(
  'gpg_renewal_config',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    personalCostPaise: bigint('personal_cost_paise', { mode: 'bigint' }).notNull().default(sql`250000`),
    teamCostPaise: bigint('team_cost_paise', { mode: 'bigint' }).notNull().default(sql`450000`),
    gpgRateBps: integer('gpg_rate_bps').notNull().default(4100),
    shirtSku: varchar('shirt_sku', { length: 64 }),
    pantSku: varchar('pant_sku', { length: 64 }),
    effectiveDate: varchar('effective_date', { length: 10 }).notNull(),
    updatedBy: text('updated_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_grc_env_effective').on(table.environment, table.effectiveDate)]
);

export const gpgRenewals = pgTable(
  'gpg_renewals',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    renewalType: varchar('renewal_type', { length: 16 }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    paymentVerified: boolean('payment_verified').notNull().default(false),
    paymentReference: text('payment_reference'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_gr_env_idem').on(table.idempotencyKey),
    uniqueIndex('uq_gr_env_acc_month_type').on(
      table.environment,
      table.accountId,
      table.monthKey,
      table.renewalType
    ),
  ]
);

export const gpgProductEntitlements = pgTable(
  'gpg_product_entitlements',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    shirtQty: integer('shirt_qty').notNull().default(1),
    pantQty: integer('pant_qty').notNull().default(1),
    shirtSku: varchar('shirt_sku', { length: 64 }),
    pantSku: varchar('pant_sku', { length: 64 }),
    qualifiedBy: varchar('qualified_by', { length: 24 }).notNull(),
    issueStatus: varchar('issue_status', { length: 24 }).notNull().default('pending'),
    stockDeducted: boolean('stock_deducted').notNull().default(false),
    issuedBy: text('issued_by'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_gpe_env_acc_month').on(table.environment, table.accountId, table.monthKey),
  ]
);

export const packageProductBundles = pgTable(
  'package_product_bundles',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    packageCode: varchar('package_code', { length: 4 }).notNull(),
    productId: text('product_id'),
    sku: varchar('sku', { length: 64 }).notNull(),
    productName: text('product_name').notNull(),
    size: varchar('size', { length: 32 }).notNull().default('Standard'),
    color: varchar('color', { length: 48 }).notNull().default('Standard'),
    quantityPcs: integer('quantity_pcs').notNull(),
    unitAllocationPaise: bigint('unit_allocation_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    isActive: boolean('is_active').notNull().default(true),
    updatedBy: text('updated_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_ppb_env_pkg_sku_var').on(
      table.environment,
      table.packageCode,
      table.sku,
      table.size,
      table.color
    ),
  ]
);

export const customerProductEntitlements = pgTable(
  'customer_product_entitlements',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    sourceAllocationId: text('source_allocation_id'),
    packageCode: varchar('package_code', { length: 4 }).notNull(),
    sku: varchar('sku', { length: 64 }).notNull(),
    productName: text('product_name').notNull(),
    size: varchar('size', { length: 32 }).notNull(),
    color: varchar('color', { length: 48 }).notNull(),
    quantityPcs: integer('quantity_pcs').notNull(),
    deliveryStatus: varchar('delivery_status', { length: 24 }).notNull().default('pending'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    issuedBy: text('issued_by'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_cpe_idempotency').on(table.idempotencyKey)]
);

export const memberRankStates = pgTable(
  'member_rank_states',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    currentCategory: varchar('current_category', { length: 4 }).notNull(),
    rankCode: varchar('rank_code', { length: 24 }).notNull().default('FRANCHISE'),
    isSeniorS: boolean('is_senior_s').notNull().default(false),
    isPresent: boolean('is_present').notNull().default(true),
    carriedForwardBvPaise: bigint('carried_forward_bv_paise', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    rolling3mTeamBvPaise: bigint('rolling_3m_team_bv_paise', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    qualifyingDirectC41Count: integer('qualifying_direct_c41_count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_mrs_env_account').on(table.environment, table.accountId)]
);

export const monthlyIncomeRuns = pgTable(
  'monthly_income_runs',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    runType: varchar('run_type', { length: 24 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('completed'),
    processedMembers: integer('processed_members').notNull().default(0),
    totalPayablePaise: bigint('total_payable_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    totalSeniorOverridePaise: bigint('total_senior_override_paise', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    totalCompanyReservePaise: bigint('total_company_reserve_paise', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    summaryJsonb: jsonb('summary_jsonb').notNull().default(sql`'{}'::jsonb`),
    executedBy: text('executed_by').notNull(),
    executedAt: timestamp('executed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_mir_idempotency').on(table.idempotencyKey),
    uniqueIndex('uq_mir_env_month_type').on(table.environment, table.monthKey, table.runType),
  ]
);

export const companyReserveLedger = pgTable(
  'company_reserve_ledger',
  {
    id: text('id').primaryKey(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    sourceAccountId: text('source_account_id').references(() => accounts.id, {
      onDelete: 'restrict',
    }),
    sourceType: varchar('source_type', { length: 32 }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_crl_idempotency').on(table.idempotencyKey)]
);

export const bvLedger = pgTable(
  'bv_ledger',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    orderId: text('order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    sourceAllocationId: text('source_allocation_id').references(() => packagePurchaseAllocations.id, {
      onDelete: 'restrict',
    }),
    calculationBatchId: text('calculation_batch_id'),
    dispatchSeq: integer('dispatch_seq').notNull().default(1),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    bvType: varchar('bv_type', { length: 32 }).notNull().default('order_dispatch'),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    eligibleQty: integer('eligible_qty').notNull().default(0),
    status: varchar('status', { length: 24 }).notNull().default('posted'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    actorId: text('actor_id').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_bvl_tx_ref').on(table.txRef),
    uniqueIndex('uq_bvl_idempotency').on(table.idempotencyKey),
    uniqueIndex('uq_bvl_env_order_seq')
      .on(table.environment, table.orderId, table.dispatchSeq)
      .where(sql`${table.orderId} IS NOT NULL AND ${table.reversalOfId} IS NULL`),
    index('idx_bvl_env_account_month').on(table.environment, table.accountId, table.monthKey),
  ]
);

export const calculationBatches = pgTable(
  'calculation_batches',
  {
    id: text('id').primaryKey(),
    batchCode: varchar('batch_code', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    engineVersion: varchar('engine_version', { length: 64 }).notNull(),
    scopeType: varchar('scope_type', { length: 24 }).notNull().default('all_eligible'),
    scopeAccountId: text('scope_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 24 }).notNull().default('computed'),
    totalMembers: integer('total_members').notNull().default(0),
    totalGrossPaise: bigint('total_gross_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    totalSeniorOverridePaise: bigint('total_senior_override_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    totalCompanyReservePaise: bigint('total_company_reserve_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    totalTaxPaise: bigint('total_tax_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    totalNetPayablePaise: bigint('total_net_payable_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    rulesSnapshotJsonb: jsonb('rules_snapshot_jsonb').notNull().default(sql`'{}'::jsonb`),
    summaryJsonb: jsonb('summary_jsonb').notNull().default(sql`'{}'::jsonb`),
    blockedReasonsJsonb: jsonb('blocked_reasons_jsonb').notNull().default(sql`'[]'::jsonb`),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    createdBy: text('created_by').notNull(),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    rejectedBy: text('rejected_by'),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_cb_batch_code').on(table.batchCode),
    uniqueIndex('uq_cb_idempotency').on(table.idempotencyKey),
    index('idx_cb_env_month').on(table.environment, table.monthKey),
  ]
);

export const seniorOverrideLedger = pgTable(
  'senior_override_ledger',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    sourceOrderId: text('source_order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    sourceIncomeEntryId: text('source_income_entry_id'),
    lowerRankAccountId: text('lower_rank_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    seniorAccountId: text('senior_account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    originalIncomePaise: bigint('original_income_paise', { mode: 'bigint' }).notNull(),
    overrideRateBps: integer('override_rate_bps').notNull().default(200),
    overrideAmountPaise: bigint('override_amount_paise', { mode: 'bigint' }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('pending'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    actorId: text('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_sol_tx_ref').on(table.txRef),
    uniqueIndex('uq_sol_idempotency').on(table.idempotencyKey),
    index('idx_sol_env_senior_month').on(table.environment, table.seniorAccountId, table.monthKey),
  ]
);

export const memberPendingIncome = pgTable(
  'member_pending_income',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    sourceOrderId: text('source_order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    sourceAllocationId: text('source_allocation_id').references(() => packagePurchaseAllocations.id, {
      onDelete: 'restrict',
    }),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    incomeType: varchar('income_type', { length: 40 }).notNull(),
    grossAmountPaise: bigint('gross_amount_paise', { mode: 'bigint' }).notNull(),
    seniorOverrideDeductedPaise: bigint('senior_override_deducted_paise', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    taxDeductedPaise: bigint('tax_deducted_paise', { mode: 'bigint' }).notNull().default(sql`0`),
    netAmountPaise: bigint('net_amount_paise', { mode: 'bigint' }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('pending'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    actorId: text('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_mpi_tx_ref').on(table.txRef),
    uniqueIndex('uq_mpi_idempotency').on(table.idempotencyKey),
    index('idx_mpi_env_account_month').on(table.environment, table.accountId, table.monthKey),
  ]
);

export const memberApprovedIncome = pgTable(
  'member_approved_income',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    pendingIncomeId: text('pending_income_id').references(() => memberPendingIncome.id, {
      onDelete: 'restrict',
    }),
    sourceOrderId: text('source_order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('approved'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    approvedBy: text('approved_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_mai_tx_ref').on(table.txRef),
    uniqueIndex('uq_mai_idempotency').on(table.idempotencyKey),
    index('idx_mai_env_account_month').on(table.environment, table.accountId, table.monthKey),
  ]
);

export const walletLedger = pgTable(
  'wallet_ledger',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    sourceOrderId: text('source_order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    approvedIncomeId: text('approved_income_id').references(() => memberApprovedIncome.id, {
      onDelete: 'restrict',
    }),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    entryDirection: varchar('entry_direction', { length: 12 }).notNull(), // 'credit' | 'debit'
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    balanceAfterPaise: bigint('balance_after_paise', { mode: 'bigint' }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('posted'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    actorId: text('actor_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_wl_tx_ref').on(table.txRef),
    uniqueIndex('uq_wl_idempotency').on(table.idempotencyKey),
    index('idx_wl_env_account').on(table.environment, table.accountId),
  ]
);

export const tokenBalanceLedger = pgTable(
  'token_balance_ledger',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    sourceOrderId: text('source_order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    tokenDeltaPaise: bigint('token_delta_paise', { mode: 'bigint' }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('posted'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    actorId: text('actor_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_tbl_tx_ref').on(table.txRef),
    uniqueIndex('uq_tbl_idempotency').on(table.idempotencyKey),
    index('idx_tbl_env_account_month').on(table.environment, table.accountId, table.monthKey),
  ]
);

export const withdrawalSettlementLedger = pgTable(
  'withdrawal_settlement_ledger',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    walletLedgerId: text('wallet_ledger_id').references(() => walletLedger.id, {
      onDelete: 'restrict',
    }),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    amountPaise: bigint('amount_paise', { mode: 'bigint' }).notNull(),
    paymentMethod: varchar('payment_method', { length: 32 }).notNull(),
    paymentReference: varchar('payment_reference', { length: 128 }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('settled'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    paidBy: text('paid_by').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_wsl_tx_ref').on(table.txRef),
    uniqueIndex('uq_wsl_idempotency').on(table.idempotencyKey),
    index('idx_wsl_env_account').on(table.environment, table.accountId),
  ]
);

export const taxDeductionLedger = pgTable(
  'tax_deduction_ledger',
  {
    id: text('id').primaryKey(),
    txRef: varchar('tx_ref', { length: 96 }).notNull(),
    environment: varchar('environment', { length: 16 }).notNull().default('production'),
    monthKey: varchar('month_key', { length: 7 }).notNull(),
    accountId: text('account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    sourceOrderId: text('source_order_id').references(() => centralOrders.id, { onDelete: 'restrict' }),
    calculationBatchId: text('calculation_batch_id').references(() => calculationBatches.id, {
      onDelete: 'restrict',
    }),
    taxType: varchar('tax_type', { length: 16 }).notNull(), // 'TDS' | 'GST'
    rateBps: integer('rate_bps').notNull(),
    baseAmountPaise: bigint('base_amount_paise', { mode: 'bigint' }).notNull(),
    taxAmountPaise: bigint('tax_amount_paise', { mode: 'bigint' }).notNull(),
    status: varchar('status', { length: 24 }).notNull().default('recorded'),
    idempotencyKey: varchar('idempotency_key', { length: 192 }).notNull(),
    reversalOfId: text('reversal_of_id'),
    actorId: text('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_tdl_tx_ref').on(table.txRef),
    uniqueIndex('uq_tdl_idempotency').on(table.idempotencyKey),
    index('idx_tdl_env_month_type').on(table.environment, table.monthKey, table.taxType),
  ]
);

