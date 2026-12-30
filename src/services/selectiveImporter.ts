/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vanguard Wholesale — Phase 2 Selective Importer (Dry-Run Only Under Gate 1A)
 *
 * Guarantees:
 *   - Dry-run performs ZERO writes to PostgreSQL and ZERO reads/writes to IndexedDB.
 *   - Commit import is hard-disabled until separate Gate 3 authorization.
 *   - Never auto-renames, auto-merges, or deletes duplicate SKUs.
 *   - Never copies legacy sellingPrice into verified MRP or approved wholesale price.
 *   - Never invents purchase costs or defaults normal product GST to 12%.
 *   - Never invents or forces a default store (e.g. 'MAIN') when storeId is absent.
 *   - Excludes legacy purchases, supplier payments, customers, users, sales, orders,
 *     expenses, accounting, Matrix, Binary, Commission, and GPG stores.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';

export const VALID_INDIA_GST_SLABS = [0, 5, 12, 18, 28] as const;

export const EXCLUDED_LEGACY_COLLECTIONS = [
  'purchases',
  'sales',
  'customers',
  'serialUsers',
  'centralOrders',
  'billingCounters',
  'serialCounters',
  'wishlists',
  'supplierPayments',
  'customerAdvances',
  'expenses',
  'appSettings',
  'accountingSettings',
  'commissionRuleConfigs',
  'commissionConfigHistory',
  'businessRules',
  'businessRuleHistory',
  'matrixTrees',
  'matrixPlacements',
  'matrixPlacementHistory',
  'binaryNodes',
  'binaryMatchLogs',
  'packageAllocations',
  'accountingCommissions',
  'commissionAdjustments',
  'accountingSettlements',
  'accountingAuditLogs',
  'gpgMonthlyStates',
  'tokenWallets',
  'tokenVouchers',
  'entitlementLedgers',
  'systemCounters',
  'tradeInquiries',
] as const;

export type ImportConflictEntityType =
  | 'category'
  | 'product'
  | 'product_variant'
  | 'supplier'
  | 'store_inventory';

export type ImportConflictType =
  | 'missing_or_invalid_sku'
  | 'duplicate_product_sku'
  | 'duplicate_variant_sku'
  | 'missing_category'
  | 'missing_store_assignment'
  | 'negative_or_invalid_stock'
  | 'missing_or_ambiguous_purchase_cost'
  | 'unverified_wholesale_price'
  | 'missing_or_invalid_gst_rate'
  | 'invalid_supplier_record';

export interface ImportConflictRecord {
  entityType: ImportConflictEntityType;
  sourceRecordId: string;
  conflictKey: string;
  conflictType: ImportConflictType;
  payloadJsonb: Record<string, unknown>;
}

export interface StagedCategory {
  id: string;
  code: string;
  name: string;
  department: string | null;
  description: string | null;
  isActive: true;
}

export interface StagedProduct {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  categoryId: string;
  brand: string | null;
  manufacturer: string | null;
  unit: 'pcs' | 'packs' | 'cartons' | 'metres' | 'rolls';
  packSizePieces: number;
  currencyCode: 'INR';
  purchaseCostAmount: null;
  purchaseCostNeedsReview: true;
  wholesalePriceAmount: null;
  wholesalePriceNeedsReview: true;
  gstRatePercent: number | null;
  gstNeedsReview: true;
  legacySnapshotJsonb: {
    legacySellingPrice: unknown;
    legacyPurchaseCost: unknown;
    legacyGstRate: unknown;
  };
  fabric: string | null;
  designStyleCode: string | null;
  collectionOccasion: string | null;
  imageUrl: string | null;
  isActive: false;
}

export interface StagedProductVariant {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  size: string;
  color: string;
  design: string | null;
  mrpAmount: null;
  mrpNeedsReview: true;
  isActive: true;
}

export interface StagedSupplier {
  id: string;
  code: string | null;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  gstNumber: string | null;
  city: string | null;
  address: string | null;
  supplierCategory: string | null;
  notes: string | null;
  isActive: true;
}

export interface StagedStoreInventory {
  storeId: string;
  variantId: string;
  onHandQty: number;
  reservedQty: 0;
  lowStockThreshold: number;
}

export interface StagedOpeningMovement {
  storeId: string;
  variantId: string;
  movementType: 'opening_import';
  onHandDelta: number;
  reservedDelta: 0;
  onHandBefore: 0;
  onHandAfter: number;
  reservedBefore: 0;
  reservedAfter: 0;
  referenceType: 'import_batch';
}

export interface ExistingCategoryRef {
  id: string;
  code: string;
  name: string;
}

export interface ExistingSupplierRef {
  id: string;
  code: string | null;
  name: string;
}

export interface ExistingMasterSnapshot {
  categories?: ExistingCategoryRef[];
  categoryCodes?: string[];
  categoryNames?: string[];
  productSkus?: string[];
  variantSkus?: string[];
  suppliers?: ExistingSupplierRef[];
  supplierCodes?: string[];
  supplierNames?: string[];
}

export interface ApprovedTargetStore {
  storeId: string;
  approvedBy: string;
  approvedAt: string;
}

export interface Phase2DryRunOptions {
  targetStore?: ApprovedTargetStore | null;
  existingSnapshot?: ExistingMasterSnapshot;
}

/**
 * Strictly customer-safe variant DTO: omits mrpNeedsReview and any internal fields.
 */
export interface CustomerCatalogVariantDto {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  size: string;
  color: string;
  design: string | null;
  mrpAmount: number | null;
  isActive: boolean;
}

/**
 * Strictly customer-safe catalog product DTO:
 * - Never exposes purchaseCostAmount, purchaseCostNeedsReview, costPriceNpr,
 *   wholesalePriceNeedsReview, gstRatePercent, gstNeedsReview, legacySnapshotJsonb,
 *   supplier metadata, or commission/matrix/binary internals.
 */
export interface CustomerCatalogProductDto {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  categoryId: string;
  brand: string | null;
  manufacturer: string | null;
  unit: string;
  packSizePieces: number;
  currencyCode: string;
  wholesalePriceAmount: number | null;
  fabric: string | null;
  designStyleCode: string | null;
  collectionOccasion: string | null;
  imageUrl: string | null;
  isActive: boolean;
  variants?: CustomerCatalogVariantDto[];
}

/**
 * Customer-facing invoice / transaction document DTO:
 * Preserves legally required GST/tax breakdowns while excluding internal purchase cost,
 * supplier data, internal review flags, and commission structures.
 */
export interface CustomerInvoiceLineDto {
  productId: string;
  variantId: string;
  sku: string;
  productName: string;
  size: string;
  color: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  hsnCode?: string | null;
  gstRatePercent: number | null;
  lineTaxAmount: number;
  lineTotal: number;
}

export interface CustomerInvoiceDto {
  invoiceNumber: string;
  orderNumber: string;
  issuedAt: string;
  customerName: string;
  customerSerial: string;
  customerGstNumber: string | null;
  currencyCode: 'INR';
  subtotalAmount: number;
  gstPercent: number | null;
  gstAmount: number;
  grandTotalAmount: number;
  noRefundNoReturnNotice: string;
  items: CustomerInvoiceLineDto[];
}

export interface Phase2DryRunReport {
  mode: 'dry_run';
  writesExecuted: false;
  commitGateLocked: true;
  sourceBackupVersion: number;
  sourceExportDate: string | null;
  sourceSha256: string;
  workerLockKey: string;
  targetStoreId: string | null;
  ignoredCollections: string[];
  canCommitCleanly: boolean;
  counts: {
    inputCategories: number;
    inputProducts: number;
    inputVariants: number;
    inputSuppliers: number;
    stagedCategories: number;
    stagedProducts: number;
    stagedVariants: number;
    stagedSuppliers: number;
    stagedInventoryRows: number;
    stagedOpeningMovements: number;
    totalConflicts: number;
  };
  conflictsByType: Record<string, number>;
  conflicts: ImportConflictRecord[];
  staged: {
    categories: StagedCategory[];
    products: StagedProduct[];
    variants: StagedProductVariant[];
    suppliers: StagedSupplier[];
    storeInventory: StagedStoreInventory[];
    openingMovements: StagedOpeningMovement[];
  };
}

const BackupEnvelopeSchema = z
  .object({
    version: z.number().int().positive().optional(),
    dbVersion: z.number().int().positive().optional(),
    exportDate: z.string().optional(),
    categories: z.array(z.record(z.string(), z.unknown())).optional(),
    products: z.array(z.record(z.string(), z.unknown())).optional(),
    suppliers: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough();

const ALLOWED_UNITS = new Set(['pcs', 'packs', 'cartons', 'metres', 'rolls']);

/**
 * Case-insensitive trimmed SKU normalization key.
 * Treats "ABC-01", "abc-01", and " ABC-01 " as identical.
 */
export function normalizeSkuKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export function validateSkuInput(raw: unknown): { valid: boolean; trimmed: string; normKey: string } {
  if (typeof raw !== 'string') {
    return { valid: false, trimmed: '', normKey: '' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) {
    return { valid: false, trimmed, normKey: trimmed.toLowerCase() };
  }
  // Reject control characters (CR, LF, TAB, NUL, etc.)
  if (/[\x00-\x1F\x7F]/.test(trimmed)) {
    return { valid: false, trimmed, normKey: trimmed.toLowerCase() };
  }
  return { valid: true, trimmed, normKey: trimmed.toLowerCase() };
}

function stableStringify(value: unknown): string {
  if (value === undefined) {
    return 'null';
  }
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error('Cannot canonicalize non-finite numeric value for SHA-256 hashing.');
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

/**
 * Computes deterministic SHA-256 over canonicalized JSON regardless of whitespace,
 * key ordering, or whether input is provided as a JSON string or parsed object.
 * Rejects malformed or empty JSON strings safely.
 */
export function computeBackupSha256(payload: unknown): string {
  if (payload === undefined) {
    throw new Error('Invalid JSON payload: undefined input cannot be hashed.');
  }
  let normalizedValue: unknown = payload;
  if (typeof payload === 'string') {
    if (!payload.trim()) {
      throw new Error('Invalid JSON payload: empty JSON string.');
    }
    try {
      normalizedValue = JSON.parse(payload);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JSON payload: malformed JSON (${detail}).`);
    }
  }
  const canonical = stableStringify(normalizedValue);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function deriveWorkerLockKey(sourceSha256: string): bigint {
  const prefixHex = sourceSha256.slice(0, 16);
  return BigInt.asIntN(64, BigInt(`0x${prefixHex}`));
}

function resolveRecordId(record: Record<string, unknown>, collection: string, index: number): string {
  if (typeof record.id === 'string' && record.id.trim()) {
    return record.id.trim();
  }
  return `POS::${collection}::${index}`;
}

function normalizeText(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeNormalizedNameKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function parseFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isValidIndiaGstSlab(rate: number | null): rate is 0 | 5 | 12 | 18 | 28 {
  return rate !== null && (VALID_INDIA_GST_SLABS as readonly number[]).includes(rate);
}

/**
 * Projects an internal variant record to a strict allowlisted customer-safe DTO,
 * stripping mrpNeedsReview and any nested internal cost/commission metadata.
 */
export function toCustomerCatalogVariantDto(
  variant: Record<string, unknown> | StagedProductVariant
): CustomerCatalogVariantDto {
  const v = variant as Record<string, unknown>;
  return {
    id: String(v.id ?? ''),
    productId: String(v.productId ?? ''),
    sku: String(v.sku ?? ''),
    barcode: normalizeText(v.barcode),
    size: String(v.size ?? 'Standard'),
    color: String(v.color ?? 'Multi'),
    design: normalizeText(v.design),
    mrpAmount: parseFiniteNumber(v.mrpAmount),
    isActive: v.isActive !== false,
  };
}

/**
 * Projects an internal product record to a strict allowlisted customer-safe catalog DTO.
 * Strips purchaseCostAmount, purchaseCostNeedsReview, costPriceNpr, wholesalePriceNeedsReview,
 * gstRatePercent, gstNeedsReview, legacySnapshotJsonb, supplier info, commission info,
 * and nested variant mrpNeedsReview flags.
 */
export function toCustomerCatalogProductDto(
  product: Record<string, unknown> | StagedProduct
): CustomerCatalogProductDto {
  const p = product as Record<string, unknown>;
  const dto: CustomerCatalogProductDto = {
    id: String(p.id ?? ''),
    sku: String(p.sku ?? ''),
    barcode: normalizeText(p.barcode),
    name: String(p.name ?? ''),
    categoryId: String(p.categoryId ?? ''),
    brand: normalizeText(p.brand),
    manufacturer: normalizeText(p.manufacturer),
    unit: String(p.unit ?? 'pcs'),
    packSizePieces: parseFiniteNumber(p.packSizePieces) ?? 1,
    currencyCode: String(p.currencyCode ?? 'INR'),
    wholesalePriceAmount: parseFiniteNumber(p.wholesalePriceAmount),
    fabric: normalizeText(p.fabric),
    designStyleCode: normalizeText(p.designStyleCode),
    collectionOccasion: normalizeText(p.collectionOccasion),
    imageUrl: normalizeText(p.imageUrl),
    isActive: Boolean(p.isActive),
  };

  if (Array.isArray(p.variants)) {
    dto.variants = p.variants.map((rawVar) =>
      toCustomerCatalogVariantDto((rawVar ?? {}) as Record<string, unknown>)
    );
  }

  return dto;
}

/**
 * Backwards-compatible wrapper that strictly returns a customer-safe catalog DTO
 * without internal purchase cost, GST review, wholesale price review, legacy snapshots,
 * or nested variant review metadata.
 */
export function stripInternalProductFields<T extends Record<string, unknown> | StagedProduct>(
  product: T
): CustomerCatalogProductDto {
  return toCustomerCatalogProductDto(product);
}

export function toCustomerCatalogDtoList(
  products: Array<Record<string, unknown> | StagedProduct>
): CustomerCatalogProductDto[] {
  return products.map((p) => toCustomerCatalogProductDto(p));
}

export const NO_REFUND_NO_RETURN_LEGAL_NOTICE =
  'No refund and no return applies to both package purchases and wholesale product orders, subject to applicable law.';

/**
 * Builds a customer-facing invoice DTO preserving legally required GST/tax information
 * while strictly stripping internal purchase costs, supplier records, review flags, and commissions.
 */
export function toCustomerInvoiceDto(invoice: Record<string, unknown>): CustomerInvoiceDto {
  const rawItems = Array.isArray(invoice.items)
    ? (invoice.items as Array<Record<string, unknown>>)
    : [];

  return {
    invoiceNumber: String(invoice.invoiceNumber ?? ''),
    orderNumber: String(invoice.orderNumber ?? ''),
    issuedAt: String(invoice.issuedAt ?? ''),
    customerName: String(invoice.customerName ?? ''),
    customerSerial: String(invoice.customerSerial ?? ''),
    customerGstNumber: normalizeText(invoice.customerGstNumber),
    currencyCode: 'INR',
    subtotalAmount: parseFiniteNumber(invoice.subtotalAmount ?? invoice.subtotal) ?? 0,
    gstPercent: parseFiniteNumber(invoice.gstPercent ?? invoice.gstRatePercent),
    gstAmount: parseFiniteNumber(invoice.gstAmount) ?? 0,
    grandTotalAmount: parseFiniteNumber(invoice.grandTotalAmount ?? invoice.grandTotal) ?? 0,
    noRefundNoReturnNotice: NO_REFUND_NO_RETURN_LEGAL_NOTICE,
    items: rawItems.map((it) => ({
      productId: String(it.productId ?? ''),
      variantId: String(it.variantId ?? ''),
      sku: String(it.sku ?? ''),
      productName: String(it.productName ?? ''),
      size: String(it.size ?? ''),
      color: String(it.color ?? ''),
      unit: String(it.unit ?? 'pcs'),
      quantity: parseFiniteNumber(it.quantity ?? it.billedQuantity ?? it.approvedQuantity) ?? 0,
      unitPrice: parseFiniteNumber(it.unitPrice) ?? 0,
      hsnCode: normalizeText(it.hsnCode),
      gstRatePercent: parseFiniteNumber(it.gstRatePercent ?? it.gstPercent),
      lineTaxAmount: parseFiniteNumber(it.lineTaxAmount) ?? 0,
      lineTotal: parseFiniteNumber(it.lineTotal) ?? 0,
    })),
  };
}

/**
 * Strict Zero-Write Dry-Run Analyzer for Legacy ClothingWholesaleDB JSON Backups.
 */
export function runPhase2DryRun(
  rawBackupInput: unknown,
  options: Phase2DryRunOptions = {}
): Phase2DryRunReport {
  if (rawBackupInput === null || rawBackupInput === undefined) {
    throw new Error('Invalid backup payload: null or undefined input.');
  }
  let parsedInput: unknown = rawBackupInput;
  if (typeof rawBackupInput === 'string') {
    if (!rawBackupInput.trim()) {
      throw new Error('Invalid backup payload: empty JSON string.');
    }
    try {
      parsedInput = JSON.parse(rawBackupInput) as unknown;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid backup payload: malformed JSON (${detail}).`);
    }
  }

  const envelope = BackupEnvelopeSchema.parse(parsedInput);
  const sourceSha256 = computeBackupSha256(parsedInput);
  const workerLockKey = deriveWorkerLockKey(sourceSha256).toString();
  const sourceBackupVersion = envelope.version ?? envelope.dbVersion ?? 0;
  const sourceExportDate = normalizeText(envelope.exportDate);

  const approvedStore =
    options.targetStore &&
    options.targetStore.storeId.trim() &&
    options.targetStore.approvedBy.trim() &&
    options.targetStore.approvedAt.trim()
      ? options.targetStore
      : null;

  const ignoredCollections = EXCLUDED_LEGACY_COLLECTIONS.filter((name) =>
    Object.prototype.hasOwnProperty.call(envelope, name)
  );

  const conflictDedup = new Map<string, ImportConflictRecord>();
  const addConflict = (conflict: ImportConflictRecord): void => {
    const dedupKey = [
      conflict.entityType,
      conflict.conflictType,
      conflict.sourceRecordId,
      conflict.conflictKey,
    ].join('||');
    if (!conflictDedup.has(dedupKey)) {
      conflictDedup.set(dedupKey, conflict);
    }
  };

  const existingCategoryByCode = new Map<string, ExistingCategoryRef[]>();
  const existingCategoryByName = new Map<string, ExistingCategoryRef[]>();
  const existingCategoryById = new Map<string, ExistingCategoryRef>();

  for (const cat of options.existingSnapshot?.categories ?? []) {
    const id = normalizeText(cat.id);
    const code = normalizeText(cat.code);
    const name = normalizeText(cat.name);
    if (!id || !code || !name) continue;
    const normalizedRef: ExistingCategoryRef = { id, code, name };
    existingCategoryById.set(id, normalizedRef);

    const normCode = normalizeNormalizedNameKey(code);
    const normName = normalizeNormalizedNameKey(name);
    existingCategoryByCode.set(normCode, [...(existingCategoryByCode.get(normCode) ?? []), normalizedRef]);
    existingCategoryByName.set(normName, [...(existingCategoryByName.get(normName) ?? []), normalizedRef]);
  }

  const legacyExistingCategoryCodes = new Set(
    (options.existingSnapshot?.categoryCodes ?? [])
      .map((c) => normalizeNormalizedNameKey(c))
      .filter(Boolean)
  );
  const legacyExistingCategoryNames = new Set(
    (options.existingSnapshot?.categoryNames ?? [])
      .map((n) => normalizeNormalizedNameKey(n))
      .filter(Boolean)
  );
  const existingProductSkus = new Set(
    (options.existingSnapshot?.productSkus ?? []).map((s) => normalizeSkuKey(s)).filter(Boolean)
  );
  const existingVariantSkus = new Set(
    (options.existingSnapshot?.variantSkus ?? []).map((s) => normalizeSkuKey(s)).filter(Boolean)
  );
  const existingSupplierCodes = new Set(
    (options.existingSnapshot?.supplierCodes ?? []).map((c) => normalizeSkuKey(c)).filter(Boolean)
  );
  const existingSupplierNames = new Set(
    (options.existingSnapshot?.supplierNames ?? [])
      .map((n) => normalizeNormalizedNameKey(n))
      .filter(Boolean)
  );
  const existingSuppliersByCode = new Map<string, ExistingSupplierRef[]>();
  const existingSuppliersByName = new Map<string, ExistingSupplierRef[]>();
  for (const sup of options.existingSnapshot?.suppliers ?? []) {
    const id = normalizeText(sup.id) ?? '';
    const code = normalizeText(sup.code);
    const name = normalizeText(sup.name);
    if (!name) continue;
    const ref: ExistingSupplierRef = { id, code, name };
    const normName = normalizeNormalizedNameKey(name);
    existingSupplierNames.add(normName);
    existingSuppliersByName.set(normName, [...(existingSuppliersByName.get(normName) ?? []), ref]);
    if (code) {
      const normCode = normalizeSkuKey(code);
      existingSupplierCodes.add(normCode);
      existingSuppliersByCode.set(normCode, [...(existingSuppliersByCode.get(normCode) ?? []), ref]);
    }
  }

  // 1. Categories (with incoming duplicate detection + existing PostgreSQL ID resolution)
  const rawCategories = envelope.categories ?? [];
  const stagedCategories: StagedCategory[] = [];
  const incomingCategoryCodeCounts = new Map<string, number>();
  const incomingCategoryNameCounts = new Map<string, number>();

  for (const rawCat of rawCategories) {
    const name = normalizeText(rawCat.name);
    const codeRaw = normalizeText(rawCat.code) ?? name;
    if (name) {
      const normName = normalizeNormalizedNameKey(name);
      incomingCategoryNameCounts.set(normName, (incomingCategoryNameCounts.get(normName) ?? 0) + 1);
    }
    if (codeRaw) {
      const normCode = normalizeNormalizedNameKey(codeRaw);
      incomingCategoryCodeCounts.set(normCode, (incomingCategoryCodeCounts.get(normCode) ?? 0) + 1);
    }
  }

  const resolvedCategoriesByCode = new Map<string, Array<{ id: string; code: string; name: string }>>();
  const resolvedCategoriesByName = new Map<string, Array<{ id: string; code: string; name: string }>>();
  const ambiguousCategoryKeys = new Set<string>();

  for (const [normCode, refs] of existingCategoryByCode.entries()) {
    resolvedCategoriesByCode.set(normCode, [...refs]);
    if (refs.length > 1) ambiguousCategoryKeys.add(`code:${normCode}`);
  }
  for (const [normName, refs] of existingCategoryByName.entries()) {
    resolvedCategoriesByName.set(normName, [...refs]);
    if (refs.length > 1) ambiguousCategoryKeys.add(`name:${normName}`);
  }

  rawCategories.forEach((rawCat, idx) => {
    const sourceRecordId = resolveRecordId(rawCat, 'categories', idx);
    const name = normalizeText(rawCat.name);
    const codeRaw = normalizeText(rawCat.code) ?? name;
    if (!name || !codeRaw) {
      addConflict({
        entityType: 'category',
        sourceRecordId,
        conflictKey: `category::${sourceRecordId}`,
        conflictType: 'missing_category',
        payloadJsonb: { ...rawCat, reason: 'Category record missing name or code' },
      });
      return;
    }

    const normCode = normalizeNormalizedNameKey(codeRaw);
    const normName = normalizeNormalizedNameKey(name);

    const dupIncomingName = (incomingCategoryNameCounts.get(normName) ?? 0) > 1;
    const dupIncomingCode = (incomingCategoryCodeCounts.get(normCode) ?? 0) > 1;

    if (dupIncomingName || dupIncomingCode) {
      if (dupIncomingName) ambiguousCategoryKeys.add(`name:${normName}`);
      if (dupIncomingCode) ambiguousCategoryKeys.add(`code:${normCode}`);
      addConflict({
        entityType: 'category',
        sourceRecordId,
        conflictKey: `category_dup::${dupIncomingName ? normName : normCode}`,
        conflictType: 'missing_category',
        payloadJsonb: {
          code: codeRaw,
          name,
          reason: dupIncomingName
            ? 'duplicate_incoming_category_name'
            : 'duplicate_incoming_category_code',
        },
      });
      return;
    }

    const pgByCode = existingCategoryByCode.get(normCode) ?? [];
    const pgByName = existingCategoryByName.get(normName) ?? [];
    const pgMatches = new Map<string, ExistingCategoryRef>();
    for (const m of [...pgByCode, ...pgByName]) {
      pgMatches.set(m.id, m);
    }

    if (pgMatches.size > 1) {
      ambiguousCategoryKeys.add(`name:${normName}`);
      ambiguousCategoryKeys.add(`code:${normCode}`);
      addConflict({
        entityType: 'category',
        sourceRecordId,
        conflictKey: `category_ambiguous::${normCode}::${normName}`,
        conflictType: 'missing_category',
        payloadJsonb: {
          code: codeRaw,
          name,
          reason: 'ambiguous_existing_category_match',
          existingMatches: Array.from(pgMatches.values()),
        },
      });
      return;
    }

    if (pgMatches.size === 1) {
      // Already present in PostgreSQL with authoritative ID: skip duplicate insert, preserve mapping
      return;
    }

    if (legacyExistingCategoryCodes.has(normCode) || legacyExistingCategoryNames.has(normName)) {
      ambiguousCategoryKeys.add(`name:${normName}`);
      ambiguousCategoryKeys.add(`code:${normCode}`);
      addConflict({
        entityType: 'category',
        sourceRecordId,
        conflictKey: `category_missing_pg_id::${normCode}`,
        conflictType: 'missing_category',
        payloadJsonb: {
          code: codeRaw,
          name,
          reason: 'existing_category_missing_authoritative_id',
        },
      });
      return;
    }

    const stagedCat: StagedCategory = {
      id: sourceRecordId,
      code: codeRaw,
      name,
      department: normalizeText(rawCat.department),
      description: normalizeText(rawCat.description),
      isActive: true,
    };
    stagedCategories.push(stagedCat);
    resolvedCategoriesByCode.set(normCode, [
      ...(resolvedCategoriesByCode.get(normCode) ?? []),
      { id: stagedCat.id, code: stagedCat.code, name: stagedCat.name },
    ]);
    resolvedCategoriesByName.set(normName, [
      ...(resolvedCategoriesByName.get(normName) ?? []),
      { id: stagedCat.id, code: stagedCat.code, name: stagedCat.name },
    ]);
  });

  // 2. Suppliers Directory (Normalized code + normalized name duplicate detection; zero balances imported)
  const rawSuppliers = envelope.suppliers ?? [];
  const stagedSuppliers: StagedSupplier[] = [];
  const incomingSupplierCodeCounts = new Map<string, number>();
  const incomingSupplierNameCounts = new Map<string, number>();
  const incomingNamesByCode = new Map<string, Set<string>>();

  for (const rawSup of rawSuppliers) {
    const name = normalizeText(rawSup.name);
    const code = normalizeText(rawSup.code);
    if (name) {
      const normName = normalizeNormalizedNameKey(name);
      incomingSupplierNameCounts.set(normName, (incomingSupplierNameCounts.get(normName) ?? 0) + 1);
      if (code) {
        const normCode = normalizeSkuKey(code);
        const set = incomingNamesByCode.get(normCode) ?? new Set<string>();
        set.add(normName);
        incomingNamesByCode.set(normCode, set);
      }
    }
    if (code) {
      const normCode = normalizeSkuKey(code);
      incomingSupplierCodeCounts.set(normCode, (incomingSupplierCodeCounts.get(normCode) ?? 0) + 1);
    }
  }

  rawSuppliers.forEach((rawSup, idx) => {
    const sourceRecordId = resolveRecordId(rawSup, 'suppliers', idx);
    const name = normalizeText(rawSup.name);
    const code = normalizeText(rawSup.code);
    if (!name) {
      addConflict({
        entityType: 'supplier',
        sourceRecordId,
        conflictKey: `supplier::${(code ?? sourceRecordId).toLowerCase()}`,
        conflictType: 'invalid_supplier_record',
        payloadJsonb: { ...rawSup, reason: 'missing_supplier_name' },
      });
      return;
    }

    const normName = normalizeNormalizedNameKey(name);
    const normCode = code ? normalizeSkuKey(code) : null;
    let supplierBlocked = false;

    if (normCode) {
      const dupIncomingCode = (incomingSupplierCodeCounts.get(normCode) ?? 0) > 1;
      const matchesExistingCode = existingSupplierCodes.has(normCode);
      if (dupIncomingCode || matchesExistingCode) {
        const incomingDiffNames = (incomingNamesByCode.get(normCode)?.size ?? 0) > 1;
        const existingCodeRefs = existingSuppliersByCode.get(normCode) ?? [];
        const existingDiffName = existingCodeRefs.some(
          (ref) => normalizeNormalizedNameKey(ref.name) !== normName
        );
        const reason =
          incomingDiffNames || existingDiffName
            ? 'duplicate_supplier_code_different_names'
            : matchesExistingCode
            ? 'existing_supplier_code_conflict'
            : 'duplicate_incoming_supplier_code';

        addConflict({
          entityType: 'supplier',
          sourceRecordId,
          conflictKey: `supplier_code::${normCode}`,
          conflictType: 'invalid_supplier_record',
          payloadJsonb: {
            code,
            name,
            reason,
            existingMatches: existingCodeRefs,
          },
        });
        supplierBlocked = true;
      }
    }

    const dupIncomingName = (incomingSupplierNameCounts.get(normName) ?? 0) > 1;
    const matchesExistingName = existingSupplierNames.has(normName);
    if (dupIncomingName || matchesExistingName) {
      const existingNameRefs = existingSuppliersByName.get(normName) ?? [];
      addConflict({
        entityType: 'supplier',
        sourceRecordId,
        conflictKey: `supplier_name::${normName}`,
        conflictType: 'invalid_supplier_record',
        payloadJsonb: {
          code,
          name,
          reason: matchesExistingName
            ? 'existing_supplier_name_conflict'
            : 'duplicate_incoming_supplier_name',
          existingMatches: existingNameRefs,
        },
      });
      supplierBlocked = true;
    }

    if (supplierBlocked) {
      return;
    }

    stagedSuppliers.push({
      id: sourceRecordId,
      code,
      name,
      contactPerson: normalizeText(rawSup.contactPerson),
      phone: normalizeText(rawSup.phone),
      email: normalizeText(rawSup.email),
      gstNumber: normalizeText(rawSup.gstNumber) ?? normalizeText(rawSup.panVat),
      city: normalizeText(rawSup.city),
      address: normalizeText(rawSup.address),
      supplierCategory: normalizeText(rawSup.category),
      notes: normalizeText(rawSup.notes),
      isActive: true,
    });
  });

  // 3. Pre-pass duplicate SKU detection across incoming products & variants
  const rawProducts = envelope.products ?? [];
  const productSkuCounts = new Map<string, number>();
  const variantSkuCounts = new Map<string, number>();
  let totalInputVariants = 0;

  for (const rawProd of rawProducts) {
    const prodSku = validateSkuInput(rawProd.sku);
    if (prodSku.valid) {
      productSkuCounts.set(prodSku.normKey, (productSkuCounts.get(prodSku.normKey) ?? 0) + 1);
    }
    const rawVariants = Array.isArray(rawProd.variants)
      ? (rawProd.variants as Record<string, unknown>[])
      : [];
    totalInputVariants += rawVariants.length;
    for (const rawVar of rawVariants) {
      const varSku = validateSkuInput(rawVar.sku);
      if (varSku.valid) {
        variantSkuCounts.set(varSku.normKey, (variantSkuCounts.get(varSku.normKey) ?? 0) + 1);
      }
    }
  }

  // 4. Products, Variants, & Store-Scoped Inventory Analysis
  const stagedProducts: StagedProduct[] = [];
  const stagedVariants: StagedProductVariant[] = [];
  const stagedInventory: StagedStoreInventory[] = [];
  const stagedOpeningMovements: StagedOpeningMovement[] = [];

  rawProducts.forEach((rawProd, prodIdx) => {
    const productRecordId = resolveRecordId(rawProd, 'products', prodIdx);
    const prodSku = validateSkuInput(rawProd.sku);
    const productName = normalizeText(rawProd.name) ?? `Unnamed-${productRecordId}`;
    const productKeyForReview = prodSku.normKey || productRecordId;

    let productBlocked = false;

    if (!prodSku.valid) {
      addConflict({
        entityType: 'product',
        sourceRecordId: productRecordId,
        conflictKey: `sku_invalid::product::${prodSku.normKey || productRecordId}`,
        conflictType: 'missing_or_invalid_sku',
        payloadJsonb: { sku: rawProd.sku ?? null, name: productName },
      });
      productBlocked = true;
    } else if (
      (productSkuCounts.get(prodSku.normKey) ?? 0) > 1 ||
      existingProductSkus.has(prodSku.normKey)
    ) {
      addConflict({
        entityType: 'product',
        sourceRecordId: productRecordId,
        conflictKey: `product_sku::${prodSku.normKey}`,
        conflictType: 'duplicate_product_sku',
        payloadJsonb: { sku: prodSku.trimmed, name: productName },
      });
      productBlocked = true;
    }

    // Category resolution: support ID, normalized code, and normalized name across staged + existing PG categories
    const explicitCatId = normalizeText(rawProd.categoryId);
    const explicitCatCode = normalizeText(rawProd.categoryCode);
    const catText = normalizeText(rawProd.category);
    const catLookupNorm = catText ? normalizeNormalizedNameKey(catText) : '';
    const codeLookupNorm = explicitCatCode ? normalizeNormalizedNameKey(explicitCatCode) : '';

    const candidateCategoryMap = new Map<string, { id: string; code: string; name: string }>();
    let categoryAmbiguous = false;

    if (explicitCatId) {
      const byId =
        existingCategoryById.get(explicitCatId) ??
        stagedCategories.find((c) => c.id === explicitCatId);
      if (byId) {
        candidateCategoryMap.set(byId.id, { id: byId.id, code: byId.code, name: byId.name });
      }
    }

    if (codeLookupNorm) {
      if (ambiguousCategoryKeys.has(`code:${codeLookupNorm}`)) categoryAmbiguous = true;
      for (const ref of resolvedCategoriesByCode.get(codeLookupNorm) ?? []) {
        candidateCategoryMap.set(ref.id, ref);
      }
    }

    if (catLookupNorm) {
      if (
        ambiguousCategoryKeys.has(`name:${catLookupNorm}`) ||
        ambiguousCategoryKeys.has(`code:${catLookupNorm}`)
      ) {
        categoryAmbiguous = true;
      }
      for (const ref of resolvedCategoriesByName.get(catLookupNorm) ?? []) {
        candidateCategoryMap.set(ref.id, ref);
      }
      for (const ref of resolvedCategoriesByCode.get(catLookupNorm) ?? []) {
        candidateCategoryMap.set(ref.id, ref);
      }
    }

    const candidateCategories = Array.from(candidateCategoryMap.values());
    let resolvedCategoryId: string | null = null;

    if (categoryAmbiguous || candidateCategories.length > 1) {
      addConflict({
        entityType: 'product',
        sourceRecordId: productRecordId,
        conflictKey: `category_ambiguous::${codeLookupNorm || catLookupNorm || productRecordId}`,
        conflictType: 'missing_category',
        payloadJsonb: {
          productSku: prodSku.trimmed || null,
          category: rawProd.category ?? null,
          categoryCode: rawProd.categoryCode ?? null,
          reason: 'ambiguous_category_match',
          candidates: candidateCategories,
        },
      });
      productBlocked = true;
    } else if (candidateCategories.length === 1) {
      resolvedCategoryId = candidateCategories[0].id;
    } else {
      const hasLegacyRefWithoutId = Boolean(
        (codeLookupNorm && legacyExistingCategoryCodes.has(codeLookupNorm)) ||
          (catLookupNorm &&
            (legacyExistingCategoryNames.has(catLookupNorm) ||
              legacyExistingCategoryCodes.has(catLookupNorm)))
      );
      addConflict({
        entityType: 'product',
        sourceRecordId: productRecordId,
        conflictKey: `category::${codeLookupNorm || catLookupNorm || explicitCatId || productRecordId}`,
        conflictType: 'missing_category',
        payloadJsonb: {
          productSku: prodSku.trimmed || null,
          category: rawProd.category ?? null,
          categoryCode: rawProd.categoryCode ?? null,
          categoryId: rawProd.categoryId ?? null,
          reason: hasLegacyRefWithoutId
            ? 'existing_category_missing_authoritative_id'
            : 'category_not_found',
        },
      });
      productBlocked = true;
    }

    // Legacy purchaseCost validation (never invent or estimate)
    const parsedPurchaseCost = parseFiniteNumber(rawProd.purchaseCost);
    if (parsedPurchaseCost === null || parsedPurchaseCost <= 0) {
      addConflict({
        entityType: 'product',
        sourceRecordId: productRecordId,
        conflictKey: `purchase_cost::${productKeyForReview}`,
        conflictType: 'missing_or_ambiguous_purchase_cost',
        payloadJsonb: {
          productSku: prodSku.trimmed || null,
          legacyPurchaseCost: rawProd.purchaseCost ?? null,
        },
      });
    }

    // Legacy sellingPrice is never auto-approved as wholesale_price_amount or copied to MRP
    addConflict({
      entityType: 'product',
      sourceRecordId: productRecordId,
      conflictKey: `wholesale_price::${productKeyForReview}`,
      conflictType: 'unverified_wholesale_price',
      payloadJsonb: {
        productSku: prodSku.trimmed || null,
        legacySellingPrice: rawProd.sellingPrice ?? null,
      },
    });

    // Normal product GST: never default to 12%; validate Indian slabs only
    const parsedGst = parseFiniteNumber(rawProd.gstRate);
    let verifiedSlabCandidate: number | null = null;
    if (!isValidIndiaGstSlab(parsedGst)) {
      addConflict({
        entityType: 'product',
        sourceRecordId: productRecordId,
        conflictKey: `gst_rate::${productKeyForReview}`,
        conflictType: 'missing_or_invalid_gst_rate',
        payloadJsonb: {
          productSku: prodSku.trimmed || null,
          legacyGstRate: rawProd.gstRate ?? null,
          validIndiaSlabs: VALID_INDIA_GST_SLABS,
        },
      });
    } else {
      // Preserve valid slab candidate, still requiring Admin verification in INR setup
      verifiedSlabCandidate = parsedGst;
    }

    const rawUnit = normalizeText(rawProd.unit)?.toLowerCase() ?? 'pcs';
    const unit = ALLOWED_UNITS.has(rawUnit)
      ? (rawUnit as StagedProduct['unit'])
      : 'pcs';
    const parsedPackSize = parseFiniteNumber(rawProd.packSizePieces);
    const packSizePieces =
      parsedPackSize !== null && Number.isInteger(parsedPackSize) && parsedPackSize > 0
        ? parsedPackSize
        : 1;

    if (!productBlocked && resolvedCategoryId) {
      stagedProducts.push({
        id: productRecordId,
        sku: prodSku.trimmed,
        barcode: normalizeText(rawProd.barcode),
        name: productName,
        categoryId: resolvedCategoryId,
        brand: normalizeText(rawProd.brand),
        manufacturer: normalizeText(rawProd.manufacturer),
        unit,
        packSizePieces,
        currencyCode: 'INR',
        purchaseCostAmount: null,
        purchaseCostNeedsReview: true,
        wholesalePriceAmount: null,
        wholesalePriceNeedsReview: true,
        gstRatePercent: verifiedSlabCandidate,
        gstNeedsReview: true,
        legacySnapshotJsonb: {
          legacySellingPrice: rawProd.sellingPrice ?? null,
          legacyPurchaseCost: rawProd.purchaseCost ?? null,
          legacyGstRate: rawProd.gstRate ?? null,
        },
        fabric: normalizeText(rawProd.fabric),
        designStyleCode: normalizeText(rawProd.designStyleCode),
        collectionOccasion: normalizeText(rawProd.collectionOccasion),
        imageUrl: normalizeText(rawProd.imageUrl),
        isActive: false,
      });
    }

    // 5. Variants & Store Inventory
    const rawVariants = Array.isArray(rawProd.variants)
      ? (rawProd.variants as Record<string, unknown>[])
      : [];

    rawVariants.forEach((rawVar, varIdx) => {
      const variantRecordId = resolveRecordId(
        rawVar,
        `products[${prodIdx}].variants`,
        varIdx
      );
      const varSku = validateSkuInput(rawVar.sku);
      const varKeyForReview = varSku.normKey || variantRecordId;
      let variantBlocked = productBlocked;

      if (!varSku.valid) {
        addConflict({
          entityType: 'product_variant',
          sourceRecordId: variantRecordId,
          conflictKey: `sku_invalid::product_variant::${varSku.normKey || variantRecordId}`,
          conflictType: 'missing_or_invalid_sku',
          payloadJsonb: {
            productId: productRecordId,
            sku: rawVar.sku ?? null,
          },
        });
        variantBlocked = true;
      } else if (
        (variantSkuCounts.get(varSku.normKey) ?? 0) > 1 ||
        existingVariantSkus.has(varSku.normKey)
      ) {
        // Never auto-rename, merge, or delete duplicate variant SKUs
        addConflict({
          entityType: 'product_variant',
          sourceRecordId: variantRecordId,
          conflictKey: `variant_sku::${varSku.normKey}`,
          conflictType: 'duplicate_variant_sku',
          payloadJsonb: {
            productId: productRecordId,
            sku: varSku.trimmed,
            size: rawVar.size ?? null,
            color: rawVar.color ?? null,
          },
        });
        variantBlocked = true;
      }

      if (!variantBlocked) {
        stagedVariants.push({
          id: variantRecordId,
          productId: productRecordId,
          sku: varSku.trimmed,
          barcode: normalizeText(rawVar.barcode),
          size: normalizeText(rawVar.size) ?? 'Standard',
          color: normalizeText(rawVar.color) ?? 'Multi',
          design: normalizeText(rawVar.design),
          mrpAmount: null, // Never copy legacy sellingPrice into MRP
          mrpNeedsReview: true,
          isActive: true,
        });
      }

      // Stock validation & store assignment check
      const rawStock = rawVar.stock;
      const parsedStock = parseFiniteNumber(rawStock);
      if (parsedStock === null || !Number.isInteger(parsedStock) || parsedStock < 0) {
        addConflict({
          entityType: 'store_inventory',
          sourceRecordId: variantRecordId,
          conflictKey: `stock::${varKeyForReview}`,
          conflictType: 'negative_or_invalid_stock',
          payloadJsonb: {
            variantSku: varSku.trimmed || null,
            rawStock: rawStock ?? null,
          },
        });
        return;
      }

      const recordStoreId = normalizeText(rawVar.storeId) ?? approvedStore?.storeId ?? null;
      if (parsedStock > 0 && !recordStoreId) {
        addConflict({
          entityType: 'store_inventory',
          sourceRecordId: variantRecordId,
          conflictKey: `store_assignment::${varKeyForReview}`,
          conflictType: 'missing_store_assignment',
          payloadJsonb: {
            variantSku: varSku.trimmed || null,
            stock: parsedStock,
            reason: 'No source storeId and no Admin-approved target_store_id',
          },
        });
        return;
      }

      if (!variantBlocked && recordStoreId) {
        const parsedThreshold = parseFiniteNumber(rawVar.lowStockAlert);
        const lowStockThreshold =
          parsedThreshold !== null && Number.isInteger(parsedThreshold) && parsedThreshold >= 0
            ? parsedThreshold
            : 15;

        stagedInventory.push({
          storeId: recordStoreId,
          variantId: variantRecordId,
          onHandQty: parsedStock,
          reservedQty: 0,
          lowStockThreshold,
        });

        if (parsedStock > 0) {
          stagedOpeningMovements.push({
            storeId: recordStoreId,
            variantId: variantRecordId,
            movementType: 'opening_import',
            onHandDelta: parsedStock,
            reservedDelta: 0,
            onHandBefore: 0,
            onHandAfter: parsedStock,
            reservedBefore: 0,
            reservedAfter: 0,
            referenceType: 'import_batch',
          });
        }
      }
    });
  });

  const conflicts = Array.from(conflictDedup.values());
  const conflictsByType: Record<string, number> = {};
  for (const c of conflicts) {
    conflictsByType[c.conflictType] = (conflictsByType[c.conflictType] ?? 0) + 1;
  }

  return {
    mode: 'dry_run',
    writesExecuted: false,
    commitGateLocked: true,
    sourceBackupVersion,
    sourceExportDate,
    sourceSha256,
    workerLockKey,
    targetStoreId: approvedStore?.storeId ?? null,
    ignoredCollections,
    canCommitCleanly: conflicts.length === 0,
    counts: {
      inputCategories: rawCategories.length,
      inputProducts: rawProducts.length,
      inputVariants: totalInputVariants,
      inputSuppliers: rawSuppliers.length,
      stagedCategories: stagedCategories.length,
      stagedProducts: stagedProducts.length,
      stagedVariants: stagedVariants.length,
      stagedSuppliers: stagedSuppliers.length,
      stagedInventoryRows: stagedInventory.length,
      stagedOpeningMovements: stagedOpeningMovements.length,
      totalConflicts: conflicts.length,
    },
    conflictsByType,
    conflicts,
    staged: {
      categories: stagedCategories,
      products: stagedProducts,
      variants: stagedVariants,
      suppliers: stagedSuppliers,
      storeInventory: stagedInventory,
      openingMovements: stagedOpeningMovements,
    },
  };
}

/**
 * Commit import remains hard-disabled under Gate 1A until separate Gate 3 authorization.
 */
export const PHASE2_COMMIT_GATE_3_ENABLED = false;

export class Phase2CommitDisabledError extends Error {
  readonly code = 'ERR_COMMIT_DISABLED_AWAITING_GATE_3';

  constructor(
    message = 'Phase 2 commit import is disabled under Gate 1A and requires separate Gate 3 authorization.'
  ) {
    super(message);
    this.name = 'Phase2CommitDisabledError';
  }
}

export async function runPhase2Commit(): Promise<never> {
  throw new Phase2CommitDisabledError();
}
