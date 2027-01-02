/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ALL_FASHION_CATEGORIES,
  OBSOLETE_CATEGORY_CODES,
  OBSOLETE_SEED_PRODUCT_IDS,
} from '../data/fashionCategories';
import { INITIAL_CLOTHING_PRODUCTS } from '../data/clothingSeed';
import { validatePurchaseLimits } from '../utils/purchaseLimitEngine';
import {
  CategoryPricesMap,
  FuturePlanItem,
  PricingCategoryKey,
  PublicWebsiteContent,
  PublicWebsiteFaqItem,
  normalizePricingCategory,
  resolveCustomerCategoryRate,
} from '../utils/categoryPricing';
import {
  getCleanTestAppSettings,
  isCleanTestModeEnabled,
  resolveActiveIndexedDbName,
} from '../config/cleanTestConfig';
import {
  SerialUserAccount,
  TreeLineHeadConfig,
  StorefrontWishlistItem,
  CentralOrder,
  CentralOrderItem,
  CentralOrderAuditEntry,
  BillingCounter,
  CustomerCategory,
  AccountStatus,
  MemberLifecycleStatus,
  AccountingSettings,
  MatrixLevelRateConfig,
  PackageAllocationRecord,
  MatrixPlacementNode,
  AccountingCommissionRecord,
  AccountingSettlementRecord,
  AccountingSettlementTarget,
  AccountingAuditLogRecord,
  LimitBalanceSnapshot,
  MemberPayableSummary,
  AccountingDashboardMetrics,
  MatrixStructureType,
  MatrixPlacementMode,
  MatrixTreeConfig,
  MatrixPlacementHistoryRecord,
  CommissionCalculationMethod,
  CommissionCalculationBase,
  CommissionRuleCategory,
  CommissionRuleItem,
  CommissionRuleConfig,
  CommissionRulePreviewLine,
  CommissionConfigPreviewResult,
  CommissionConfigHistoryRecord,
  PresentationVisibilitySettings,
  PackageRuleDefinition,
  BusinessRuleConfig,
  BusinessRuleHistoryRecord,
  BinaryTreeNode,
  BinaryMatchLogRecord,
  CommissionAdjustmentRecord,
  GpgMonthlyStateRecord,
  TokenWalletRecord,
  TokenVoucherRecord,
  EntitlementLedgerRecord,
  EntitlementSkuQuotaState,
  TradeInquiryRecord,
  SystemCounterRecord,
} from '../types';
import {
  createDefaultBusinessRuleConfig,
  evaluatePermanentCRank,
  simulateUnifiedBusinessEngine,
  validatePackageSplit,
} from '../utils/businessEngine';

export type {
  SerialUserAccount,
  StorefrontWishlistItem,
  CentralOrder,
  CentralOrderItem,
  CentralOrderAuditEntry,
  BillingCounter,
  CustomerCategory,
  AccountStatus,
  MemberLifecycleStatus,
  AccountingSettings,
  MatrixLevelRateConfig,
  PackageAllocationRecord,
  MatrixPlacementNode,
  AccountingCommissionRecord,
  AccountingSettlementRecord,
  AccountingSettlementTarget,
  AccountingAuditLogRecord,
  MemberPayableSummary,
  AccountingDashboardMetrics,
  MatrixStructureType,
  MatrixPlacementMode,
  MatrixTreeConfig,
  MatrixPlacementHistoryRecord,
  CommissionCalculationMethod,
  CommissionCalculationBase,
  CommissionRuleCategory,
  CommissionRuleItem,
  CommissionRuleConfig,
  CommissionRulePreviewLine,
  CommissionConfigPreviewResult,
  CommissionConfigHistoryRecord,
  PresentationVisibilitySettings,
  PackageRuleDefinition,
  BusinessRuleConfig,
  BusinessRuleHistoryRecord,
  BinaryTreeNode,
  BinaryMatchLogRecord,
  CommissionAdjustmentRecord,
  GpgMonthlyStateRecord,
  TokenWalletRecord,
  TokenVoucherRecord,
  EntitlementLedgerRecord,
  EntitlementSkuQuotaState,
  TradeInquiryRecord,
  SystemCounterRecord,
};

export {
  createDefaultBusinessRuleConfig,
  evaluatePermanentCRank,
  simulateUnifiedBusinessEngine,
  validatePackageSplit,
};

// ============================================================================
// OFFLINE-FIRST & CENTRAL SHARED DATABASE REPOSITORY FOR CLOTHING WHOLESALE
// ============================================================================

export function generateSecureHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateSecureSalt(prefix = 'salt'): string {
  return `${prefix}_${generateSecureHex(16)}`;
}

export function generateSecureActivationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < bytes.length; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `ACT-${code}`;
}

export function normalizeVerificationName(value?: string): string {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeVerificationPhone(value?: string): string {
  return (value || '').replace(/\D/g, '');
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`${password}::clothing_salt::${salt}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashOwnerPin(pin: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`${pin.trim()}::master_terminal_pin_salt::v1`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

let dbBroadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    dbBroadcastChannel = new BroadcastChannel('clothing_db_channel');
  }
} catch {
  // BroadcastChannel unavailable
}

export function notifyDbUpdated(entity?: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('clothing_db_updated', {
        detail: { entity, timestamp: Date.now() },
      })
    );
    try {
      dbBroadcastChannel?.postMessage({ entity, timestamp: Date.now() });
    } catch {
      // Broadcast error ignore
    }
  }
}

export function formatSerialNumber(category: CustomerCategory, num: number): string {
  if (num <= 9999) {
    return `${category}-${String(num).padStart(4, '0')}`;
  }
  return `${category}-${num}`;
}

export function generateUserNumber(category: CustomerCategory): string {
  // Fallback helper, sequential generator in class is preferred
  return formatSerialNumber(category, Math.floor(1000 + Math.random() * 9000));
}

export interface ProductVariant {
  id: string;
  size: string; // e.g., 'XS', 'S', 'M', 'L', 'XL', 'XXL', '32', '34', 'Custom'
  color: string; // e.g., 'Black', 'Navy', 'Olive', 'Maroon'
  design?: string; // Optional pattern or print variation
  sku: string; // e.g., 'SHT-OXF-BLK-M'
  barcode?: string;
  stock: number;
  lowStockAlert?: number;
}

export interface ClothingProduct {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  department?: string; // 'Men’s Collection' | 'Women’s Collection'
  category: string;
  productType?: 'Formal' | 'Casual' | 'Ethnic';
  description?: string;
  brand: string;
  supplier: string;
  manufacturer?: string; // Manufacturer, company, or production-house details
  unit: 'pcs' | 'packs' | 'cartons' | 'metres' | 'rolls';
  packSizePieces?: number; // e.g., 10 or 12 pcs per pack if sold as pack
  purchaseCost: number; // Cost per unit in INR
  sellingPrice: number; // Default wholesale selling price per unit in INR (fallback)
  categoryPrices?: CategoryPricesMap; // Three independent category rates (cat1, cat2, cat3)
  maxOrderQuantity?: number; // Optional per-order max quantity cap
  purchaseLimitCap?: number; // Optional per-order value cap for this product
  variants: ProductVariant[];
  totalStock: number;
  fabric?: string; // Fabric / material e.g., 'Pure Mulberry Silk', 'Georgette', '100% Cotton'
  designStyleCode?: string; // Design or style code e.g. 'BDL-ZAR-01'
  collectionOccasion?: string; // Collection or occasion e.g. 'Bridal & Trousseau', 'Wedding 2026'
  gstRate?: number; // Configurable GST rate percentage (e.g., 12)
  imageUrl?: string;
  authorizedCategories?: CustomerCategory[]; // Categories authorized to view/order in storefront (C, B, F)
  isActive: boolean;
  isFeatured?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  type:
    | 'purchase'
    | 'cash_sale'
    | 'sale_refund'
    | 'order_billing'
    | 'order_reversal'
    | 'adjustment'
    | 'damaged'
    | 'purchase_return';
  quantityDelta: number; // e.g., -5 for sale, +10 for purchase
  stockBefore: number;
  stockAfter: number;
  referenceId: string; // Invoice number, Purchase ID, or Reason
  reason: string;
  timestamp: string;
  billingCounterId?: string;
  performedBy?: string;
}

export interface PurchaseItem {
  productId: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseRecord {
  id: string;
  purchaseNumber: string; // e.g. PUR-2026-0001
  supplierName: string;
  supplierPhone?: string;
  supplierBillNo?: string;
  purchaseDate: string;
  items: PurchaseItem[];
  totalCost: number;
  notes?: string;
  createdAt: string;
}

export interface SaleLineItem {
  productId: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  design?: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  discount: number; // flat discount or per item
  lineTotal: number;
  purchaseCostAtSale: number; // to calculate real gross profit offline
  imageUrl?: string;
}

export interface CashSale {
  id: string;
  invoiceNumber: string; // e.g., INV-2026-0001
  timestamp: string;
  items: SaleLineItem[];
  subtotal: number;
  discountTotal: number;
  taxRatePercent: number;
  taxAmount: number;
  grandTotal: number;
  cashReceived: number;
  changeReturned: number;
  paymentMethod: 'cash' | 'fonepay_qr' | 'bank_transfer' | 'cheque';
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerCategory?: CustomerCategory;
  customerSerial?: string;
  customerFourDigitCode?: string;
  orderId?: string;
  orderNumber?: string;
  staffName?: string;
  billingCounterId?: string;
  status: 'completed' | 'cancelled' | 'refunded';
  reversalReason?: string;
  reversedAt?: string;
  notes?: string;
  paymentStatus?: 'paid' | 'unpaid' | 'partial';
  amountPaid?: number;
  paymentConfirmedAt?: string;
  paymentReference?: string;
  paymentMethodRecorded?: string;
  paymentNotes?: string;
}

export interface StorefrontSettings {
  whatsAppNumber?: string;
  businessGreeting?: string;
  announcementBanner?: string;
  featuredCollections?: string[];
  showStockCount?: boolean;
  requireCustomerApproval?: boolean;
}

export interface AppSettings {
  id: 'main';
  businessName: string;
  tradingName: string;
  panVatNumber: string;
  address: string;
  phone: string;
  email: string;
  currency: string;
  currencySymbol: string;
  invoicePrefix: string;
  invoiceFooterNote: string;
  taxEnabled: boolean;
  defaultVatPercent: number;
  allowNegativeStock: boolean;
  defaultLowStockThreshold: number;
  thermalPrinterWidth: '58mm' | '80mm';
  ownerPinHash?: string; // Optional SHA-256 local app lock
  isAppLocked?: boolean;
  lastBackupDate?: string;
  cbfAmounts?: {
    C?: number | null;
    B?: number | null;
    F?: number | null;
  };
  customerRegistrationsEnabled?: boolean;
  storefrontProductsVisible?: boolean;
  storefrontSettings?: StorefrontSettings;
  hideTierPricing?: boolean; // When true, hides tier-based pricing info across Storefront
  manufacturerName?: string; // Factory / production entity name
  factoryLocation?: string; // Industrial / mill location
  manufacturingCapabilities?: string; // Production scale, machinery, spinning / weaving notes
  productSpecialties?: string; // Key product lines e.g. "Heavy fleece, 100% combed cotton, piqué polo"
  companyOverviewText?: string; // Intro copy for Store Portal Overview
  slogan?: string; // Official brand slogan (e.g., Style. Quality. Elegance.)
  companyLogoUrl?: string; // Uploaded official company logo (max 2MB PNG/JPG/JPEG/WebP)
  companyPhotos?: Array<{ id: string; title: string; imageUrl: string; uploadedAt: string }>; // Company photos (max 5MB)
  promotionalBanners?: Array<{ id: string; title: string; imageUrl: string; uploadedAt: string }>; // Promotional banners (max 5MB)
  brandLogos?: string[]; // Brand & manufacturing logos
  bannerImageUrl?: string; // Primary hero / banner photo
  aboutShowcaseImages?: Array<{ title: string; imageUrl: string; description: string; gsm?: string }>;
  designatedPosCounterId?: string; // Single designated POS Counter
  futurePlans?: FuturePlanItem[]; // Admin-managed Company Future Plans (zero IDB version bump)
  websiteContent?: PublicWebsiteContent; // Admin-managed Public Website copy
  websiteFaqItems?: PublicWebsiteFaqItem[]; // Admin-managed Public Website FAQs
  packageCategoryMap?: Partial<Record<CustomerCategory, PricingCategoryKey>>; // Optional package -> cat1/cat2/cat3 default map
  treeLineConfigs?: TreeLineHeadConfig[]; // Admin-configured Tree-Line Heads & permitted alphabets (zero IDB version bump)
}

export interface WholesaleCustomer {
  id: string; // Permanent unique customer ID
  name: string; // Required customer identifying name
  category: CustomerCategory; // Legacy combined field preserved for full compatibility
  packageRank?: string; // Separated Package / Rank field (e.g. Franchise, Baron, Count)
  customerCategory?: string; // Separated Customer Category field
  pricingCategory?: PricingCategoryKey; // Authoritative assigned rate tier (cat1 | cat2 | cat3)
  treeLineHeadId?: string; // Assigned tree-line head customer ID
  treeLineHeadCode?: string; // Assigned tree-line head code / serial
  treeLineHeadName?: string; // Assigned tree-line head display name
  treeLineAlphabet?: string; // Admin-selected Tree-Line Alphabet belonging to selected Tree-Line Head
  paymentVerified?: boolean; // Persisted Admin payment verification flag
  paymentVerifiedAt?: string;
  paymentVerifiedBy?: string;
  profilePhotoUrl?: string; // Optional profile photo
  serialNumber: string; // Sequential serial number, e.g. 'C-0001'
  fourDigitCode?: string; // Auto-generated unique 4-digit customer code e.g. '0047'
  shortCode?: string; // Optional admin short code
  phone?: string;
  email?: string;
  panVat?: string;
  city?: string;
  address?: string;
  notes?: string;
  status: AccountStatus;
  approvalStatus?: 'approved' | 'pending' | 'rejected';
  isArchived?: boolean;
  rejectionReason?: string;
  deactivatedAt?: string;
  deactivationReason?: string;
  reactivationRequestedAt?: string;
  reactivationRequestReason?: string;
  initialPackageCategory?: CustomerCategory;
  upgradedFromCategory?: CustomerCategory;
  upgradedToCAt?: string;
  sponsorCustomerId?: string;
  sponsorSerial?: string;
  cRankAchieved?: boolean;
  cRankAchievedAt?: string;
  cRankOptionMatched?: 'option_1' | 'option_2' | 'legacy';
  premiumStatus?: 'none' | 'premium';
  premiumQualifiedAt?: string;
  qualifyingDirectCIds?: string[];
  registrationDate: string;
  businessName?: string;
  passwordHash?: string;
  salt?: string;
  createdAt: string;
  updatedAt?: string;
  totalPurchasesNpr?: number;
  categoryLimitNpr?: number;
  openingBalanceNpr?: number;
  advanceBalanceNpr?: number;
}

export interface SerialCounterRecord {
  category: CustomerCategory;
  lastNumber: number;
  updatedAt: string;
}

export interface WholesaleSupplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email?: string;
  city: string;
  address: string;
  category: string; // e.g. "Fabric Mill", "Ready-made Garments", "Trims & Zippers"
  notes?: string;
  openingBalanceNpr?: number;
  totalPurchasedNpr?: number;
  totalPaidNpr?: number;
  createdAt: string;
}

export interface SupplierPaymentRecord {
  id: string;
  supplierId: string;
  supplierName: string;
  purchaseId?: string;
  purchaseNumber?: string;
  amount: number;
  paymentDate: string;
  paymentMethod: 'cash' | 'bank_transfer' | 'cheque' | 'fonepay_qr';
  reference: string;
  notes?: string;
  staffName?: string;
  createdAt: string;
}

export interface CustomerAdvanceRecord {
  id: string;
  customerId: string;
  customerSerial: string;
  customerName: string;
  amount: number;
  allocatedAmount: number;
  remainingAmount: number;
  paymentMethod: 'cash' | 'bank_transfer' | 'cheque' | 'fonepay_qr';
  reference: string;
  notes?: string;
  staffName?: string;
  status: 'active' | 'fully_allocated' | 'refunded';
  createdAt: string;
  allocatedInvoices?: Array<{ invoiceNumber: string; amount: number; allocatedAt: string }>;
}

export interface WholesaleExpense {
  id: string;
  date: string;
  category: string; // "Shop Rent", "Cargo / Freight", "Packaging Materials", "Staff Tea & Meals", "Electricity & Utilities", "Miscellaneous"
  amount: number;
  description: string;
  voucherNumber?: string;
  paymentMethod: 'cash';
  createdAt: string;
}

export interface WholesaleCategory {
  id: string;
  name: string;
  code: string;
  department?: string; // 'Formal & Western Wear' | 'Women’s Ethnic Wear' | 'Dresses & Fashion' | 'Men’s Traditional Wear' | 'Textiles & Fabrics'
  description?: string;
  createdAt: string;
}

export const DB_NAME = 'ClothingWholesaleDB';
export const DB_VERSION = 8;
export const REQUIRED_STORES = [
  'products',
  'purchases',
  'sales',
  'stockMovements',
  'appSettings',
  'customers',
  'suppliers',
  'expenses',
  'categories',
  'serialUsers',
  'centralOrders',
  'billingCounters',
  'serialCounters',
  'wishlists',
  'supplierPayments',
  'customerAdvances',
];

export interface BackupCollectionInfo {
  storeName: string;
  jsonKey: string;
  label: string;
  isObject?: boolean;
}

export const BACKUP_COLLECTIONS: BackupCollectionInfo[] = [
  { storeName: 'products', jsonKey: 'products', label: 'Garment Catalog & Variants' },
  { storeName: 'purchases', jsonKey: 'purchases', label: 'Inward Purchases from Mills' },
  { storeName: 'sales', jsonKey: 'sales', label: 'Sales Invoices & POS Receipts' },
  { storeName: 'stockMovements', jsonKey: 'stockMovements', label: 'Stock Movement Audit Logs' },
  { storeName: 'appSettings', jsonKey: 'settings', label: 'Business Profile & Tax Settings', isObject: true },
  { storeName: 'customers', jsonKey: 'customers', label: 'Wholesale Customer Directory' },
  { storeName: 'suppliers', jsonKey: 'suppliers', label: 'Fabric Mills & Suppliers' },
  { storeName: 'expenses', jsonKey: 'expenses', label: 'Operating Expense Vouchers' },
  { storeName: 'categories', jsonKey: 'categories', label: 'Garment Categories' },
  { storeName: 'serialUsers', jsonKey: 'serialUsers', label: 'Storefront Customer Logins' },
  { storeName: 'centralOrders', jsonKey: 'centralOrders', label: 'Central Wholesale Orders' },
  { storeName: 'billingCounters', jsonKey: 'billingCounters', label: 'POS Billing Workstations' },
  { storeName: 'serialCounters', jsonKey: 'serialCounters', label: 'Sequential Serial Counters' },
  { storeName: 'wishlists', jsonKey: 'wishlists', label: 'Customer Wishlists' },
  { storeName: 'supplierPayments', jsonKey: 'supplierPayments', label: 'Supplier Payment Vouchers (A/P)' },
  { storeName: 'customerAdvances', jsonKey: 'customerAdvances', label: 'Customer Advance Deposits' },
];

export const EXTENDED_BACKUP_COLLECTIONS: BackupCollectionInfo[] = [
  { storeName: 'accountingSettings', jsonKey: 'accountingSettings', label: 'Accounting & Tax Allocation Rules', isObject: true },
  { storeName: 'commissionRuleConfigs', jsonKey: 'commissionRuleConfigs', label: 'Commission Rule Configurations' },
  { storeName: 'commissionConfigHistory', jsonKey: 'commissionConfigHistory', label: 'Commission Rule Change History' },
  { storeName: 'businessRules', jsonKey: 'businessRules', label: 'Unified Business Rules (F/B/C)' },
  { storeName: 'businessRuleHistory', jsonKey: 'businessRuleHistory', label: 'Business Rule Change History' },
  { storeName: 'matrixTrees', jsonKey: 'matrixTrees', label: 'Matrix Tree Configurations' },
  { storeName: 'matrixPlacements', jsonKey: 'matrixPlacements', label: 'Matrix Member Placements' },
  { storeName: 'matrixPlacementHistory', jsonKey: 'matrixPlacementHistory', label: 'Matrix Placement & Move History' },
  { storeName: 'binaryNodes', jsonKey: 'binaryNodes', label: 'Binary Left / Right Tree Nodes' },
  { storeName: 'binaryMatchLogs', jsonKey: 'binaryMatchLogs', label: 'Binary Pair Matching Logs' },
  { storeName: 'packageAllocations', jsonKey: 'packageAllocations', label: 'F/B/C Package Financial Allocations' },
  { storeName: 'accountingCommissions', jsonKey: 'accountingCommissions', label: 'Commission Ledger (Rapid, Matrix, Binary)' },
  { storeName: 'commissionAdjustments', jsonKey: 'commissionAdjustments', label: 'Manual Commission Adjustments' },
  { storeName: 'accountingSettlements', jsonKey: 'accountingSettlements', label: 'Payout & Government Tax / GST Settlements' },
  { storeName: 'accountingAuditLogs', jsonKey: 'accountingAuditLogs', label: 'Accounting, Settings & Tax Audit Logs' },
  { storeName: 'gpgMonthlyStates', jsonKey: 'gpgMonthlyStates', label: 'GPG Monthly Eligibility & Switch States' },
  { storeName: 'tokenWallets', jsonKey: 'tokenWallets', label: 'Member Cash-Counter Token Wallets' },
  { storeName: 'tokenVouchers', jsonKey: 'tokenVouchers', label: 'Token Cash-Counter Vouchers' },
  { storeName: 'entitlementLedgers', jsonKey: 'entitlementLedgers', label: 'Member F/B/C Product Entitlements' },
  { storeName: 'systemCounters', jsonKey: 'systemCounters', label: 'Sequential System Document Counters' },
  { storeName: 'tradeInquiries', jsonKey: 'tradeInquiries', label: 'Storefront B2B Trade Inquiries' },
];

export const ALL_BACKUP_COLLECTIONS: BackupCollectionInfo[] = [
  ...BACKUP_COLLECTIONS,
  ...EXTENDED_BACKUP_COLLECTIONS,
];

export interface BackupValidationSummary {
  version: number;
  exportDate?: string;
  isComplete16Stores: boolean;
  isComplete37Stores: boolean;
  isLegacy16StoreBackup: boolean;
  isLegacyOrPartial: boolean;
  missingStores: string[];
  presentStores: string[];
  missingCoreStores: string[];
  presentCoreStores: string[];
  missingExtendedStores: string[];
  presentExtendedStores: string[];
  collectionCounts: Record<string, number>;
  productsCount: number;
  customersCount: number;
  salesCount: number;
  purchasesCount: number;
  stockMovementsCount: number;
  suppliersCount: number;
  expensesCount: number;
  categoriesCount: number;
  serialUsersCount: number;
  centralOrdersCount: number;
  billingCountersCount: number;
  serialCountersCount: number;
  wishlistsCount: number;
  supplierPaymentsCount: number;
  customerAdvancesCount: number;
  hasSettings: boolean;
}

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  version?: number;
  exportDate?: string;
  isComplete16Stores?: boolean;
  isComplete37Stores?: boolean;
  isLegacy16StoreBackup?: boolean;
  isLegacyOrPartial?: boolean;
  missingStores?: string[];
  presentStores?: string[];
  missingCoreStores?: string[];
  presentCoreStores?: string[];
  missingExtendedStores?: string[];
  presentExtendedStores?: string[];
  collectionCounts?: Record<string, number>;
  summary?: BackupValidationSummary;
}

export interface RestoreBackupOptions {
  mode?: 'full' | 'legacy_merge';
  preserveAbsentStores?: boolean;
  mergeStrategy?: 'replace_collections' | 'upsert_records';
}

export class ClothingDatabase {
  private db: IDBDatabase | null = null;
  private isConnecting: Promise<IDBDatabase> | null = null;
  private inFlightProductsRead: Promise<ClothingProduct[]> | null = null;
  private inFlightSeedPromise: Promise<void> | null = null;
  private orderLimitLocks = new Map<string, Promise<unknown>>();
  public readonly dbName: string;
  public dbVersion: number;
  public readonly cleanTestMode: boolean;

  private static readonly REQUIRED_OBJECT_STORES: ReadonlyArray<string> = [
    'products',
    'purchases',
    'sales',
    'stockMovements',
    'appSettings',
    'customers',
    'suppliers',
    'expenses',
    'categories',
    'serialUsers',
    'centralOrders',
    'wishlists',
    'billingCounters',
    'serialCounters',
    'supplierPayments',
    'customerAdvances',
    'accountingSettings',
    'packageAllocations',
    'matrixPlacements',
    'accountingCommissions',
    'accountingSettlements',
    'accountingAuditLogs',
    'matrixTrees',
    'matrixPlacementHistory',
    'commissionRuleConfigs',
    'commissionConfigHistory',
    'systemCounters',
    'businessRules',
    'businessRuleHistory',
    'binaryNodes',
    'binaryMatchLogs',
    'commissionAdjustments',
    'gpgMonthlyStates',
    'tokenWallets',
    'tokenVouchers',
    'entitlementLedgers',
    'tradeInquiries',
  ];

  constructor(
    customDbName?: string,
    customDbVersion?: number,
    options?: { cleanTestMode?: boolean }
  ) {
    this.cleanTestMode = options?.cleanTestMode ?? isCleanTestModeEnabled();
    this.dbName = customDbName || (this.cleanTestMode ? resolveActiveIndexedDbName() : DB_NAME);
    this.dbVersion = customDbVersion || DB_VERSION;
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.isConnecting = null;
    }
  }

  private async openTransaction(
    storeNames: string | string[],
    mode: IDBTransactionMode = 'readonly'
  ): Promise<IDBTransaction> {
    const db = await this.getDb();
    try {
      return db.transaction(storeNames, mode);
    } catch (err: any) {
      const errName = err?.name;
      if (errName === 'InvalidStateError' || errName === 'NotFoundError') {
        try {
          db.close();
        } catch {}
        this.db = null;
        this.isConnecting = null;
        const freshDb = await this.getDb();
        return freshDb.transaction(storeNames, mode);
      }
      throw err;
    }
  }

  async getDb(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    if (this.isConnecting) return this.isConnecting;

    this.isConnecting = new Promise<IDBDatabase>((resolve, reject) => {
      const applyUpgrade = (event: IDBVersionChangeEvent) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // 1. Products store
        if (!db.objectStoreNames.contains('products')) {
          const productStore = db.createObjectStore('products', { keyPath: 'id' });
          productStore.createIndex('by_category', 'category', { unique: false });
          productStore.createIndex('by_sku', 'sku', { unique: false });
          productStore.createIndex('by_name', 'name', { unique: false });
        }

        // 2. Purchases store
        if (!db.objectStoreNames.contains('purchases')) {
          const purchaseStore = db.createObjectStore('purchases', { keyPath: 'id' });
          purchaseStore.createIndex('by_number', 'purchaseNumber', { unique: true });
          purchaseStore.createIndex('by_date', 'purchaseDate', { unique: false });
        }

        // 3. Cash Sales store
        if (!db.objectStoreNames.contains('sales')) {
          const salesStore = db.createObjectStore('sales', { keyPath: 'id' });
          salesStore.createIndex('by_invoice', 'invoiceNumber', { unique: true });
          salesStore.createIndex('by_date', 'timestamp', { unique: false });
          salesStore.createIndex('by_status', 'status', { unique: false });
        }

        // 4. Stock Movements store
        if (!db.objectStoreNames.contains('stockMovements')) {
          const movementStore = db.createObjectStore('stockMovements', { keyPath: 'id' });
          movementStore.createIndex('by_product', 'productId', { unique: false });
          movementStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        }

        // 5. Settings store
        if (!db.objectStoreNames.contains('appSettings')) {
          db.createObjectStore('appSettings', { keyPath: 'id' });
        }

        // 6. Customers store (v2)
        if (!db.objectStoreNames.contains('customers')) {
          const customerStore = db.createObjectStore('customers', { keyPath: 'id' });
          customerStore.createIndex('by_name', 'name', { unique: false });
          customerStore.createIndex('by_phone', 'phone', { unique: false });
          customerStore.createIndex('by_serial', 'serialNumber', { unique: false });
          customerStore.createIndex('by_category', 'category', { unique: false });
        } else {
          const tx = (event.target as IDBOpenDBRequest).transaction;
          if (tx) {
            const customerStore = tx.objectStore('customers');
            if (!customerStore.indexNames.contains('by_serial')) {
              customerStore.createIndex('by_serial', 'serialNumber', { unique: false });
            }
            if (!customerStore.indexNames.contains('by_category')) {
              customerStore.createIndex('by_category', 'category', { unique: false });
            }
          }
        }

        // 7. Suppliers store (v2)
        if (!db.objectStoreNames.contains('suppliers')) {
          const supplierStore = db.createObjectStore('suppliers', { keyPath: 'id' });
          supplierStore.createIndex('by_name', 'name', { unique: false });
        }

        // 8. Expenses store (v2)
        if (!db.objectStoreNames.contains('expenses')) {
          const expenseStore = db.createObjectStore('expenses', { keyPath: 'id' });
          expenseStore.createIndex('by_date', 'date', { unique: false });
          expenseStore.createIndex('by_category', 'category', { unique: false });
        }

        // 9. Categories store (v2)
        if (!db.objectStoreNames.contains('categories')) {
          db.createObjectStore('categories', { keyPath: 'id' });
        }

        // 10. Serial Users store (v3) - Unique User Number / Serial Code login with hashed passwords
        if (!db.objectStoreNames.contains('serialUsers')) {
          const userStore = db.createObjectStore('serialUsers', { keyPath: 'id' });
          userStore.createIndex('by_userNumber', 'userNumber', { unique: true });
          userStore.createIndex('by_category', 'category', { unique: false });
          userStore.createIndex('by_phone', 'phone', { unique: false });
          userStore.createIndex('by_status', 'status', { unique: false });
        }

        // 11. Central Orders store (v3) - Central order review, approval, tracking & atomic billing
        if (!db.objectStoreNames.contains('centralOrders')) {
          const orderStore = db.createObjectStore('centralOrders', { keyPath: 'id' });
          orderStore.createIndex('by_orderNumber', 'orderNumber', { unique: true });
          orderStore.createIndex('by_userNumber', 'userNumber', { unique: false });
          orderStore.createIndex('by_category', 'customerCategory', { unique: false });
          orderStore.createIndex('by_status', 'status', { unique: false });
          orderStore.createIndex('by_date', 'submissionDate', { unique: false });
        }

        // 12. Wishlists store (v3) - Private per-user saved products
        if (!db.objectStoreNames.contains('wishlists')) {
          const wishlistStore = db.createObjectStore('wishlists', { keyPath: 'id' });
          wishlistStore.createIndex('by_userNumber', 'userNumber', { unique: false });
          wishlistStore.createIndex('by_product', 'productId', { unique: false });
        }

        // 13. Billing Workstations / Counters (v3) - Shared central backend counters & terminals
        if (!db.objectStoreNames.contains('billingCounters')) {
          const counterStore = db.createObjectStore('billingCounters', { keyPath: 'id' });
          counterStore.createIndex('by_code', 'code', { unique: true });
        }

        // 14. Serial Counters store (v4) - Atomic sequential counters for C, B, F categories
        if (!db.objectStoreNames.contains('serialCounters')) {
          db.createObjectStore('serialCounters', { keyPath: 'category' });
        }

        // 15. Supplier Payments store (v5) - Accounts Payable records for fabric mills & garment manufacturers
        if (!db.objectStoreNames.contains('supplierPayments')) {
          const spStore = db.createObjectStore('supplierPayments', { keyPath: 'id' });
          spStore.createIndex('by_supplier', 'supplierId', { unique: false });
          spStore.createIndex('by_date', 'paymentDate', { unique: false });
        }

        // 16. Customer Advances store (v5) - Unallocated advance deposits prior to invoice billing
        if (!db.objectStoreNames.contains('customerAdvances')) {
          const advStore = db.createObjectStore('customerAdvances', { keyPath: 'id' });
          advStore.createIndex('by_customer', 'customerId', { unique: false });
          advStore.createIndex('by_serial', 'customerSerial', { unique: false });
          advStore.createIndex('by_date', 'createdAt', { unique: false });
        }

        // 17. Accounting Settings store (v6) - Admin Accounting rules (C Package ₹101k, 12% GST, Rapid Money, 11.11%, Matrix L1-L8)
        if (!db.objectStoreNames.contains('accountingSettings')) {
          db.createObjectStore('accountingSettings', { keyPath: 'id' });
        }

        // 18. Package Allocations store (v6) - Immutable C Package financial splits
        if (!db.objectStoreNames.contains('packageAllocations')) {
          const allocStore = db.createObjectStore('packageAllocations', { keyPath: 'id' });
          allocStore.createIndex('by_sourceKey', 'sourceKey', { unique: true });
          allocStore.createIndex('by_customer', 'customerId', { unique: false });
          allocStore.createIndex('by_createdAt', 'createdAt', { unique: false });
        }

        // 19. Matrix Placements store (v6) - Single-line 4-wide BFS spillover matrix linked to existing customers
        if (!db.objectStoreNames.contains('matrixPlacements')) {
          const matrixStore = db.createObjectStore('matrixPlacements', { keyPath: 'id' });
          matrixStore.createIndex('by_position', 'positionNumber', { unique: true });
          matrixStore.createIndex('by_parent', 'parentCustomerId', { unique: false });
        }

        // 20. Accounting Commissions store (v6) - Rapid Money (once, 0% deduction) + Matrix Commissions (11.11% Gov deduction)
        if (!db.objectStoreNames.contains('accountingCommissions')) {
          const commStore = db.createObjectStore('accountingCommissions', { keyPath: 'id' });
          commStore.createIndex('by_idempotencyKey', 'idempotencyKey', { unique: true });
          commStore.createIndex('by_recipient', 'recipientCustomerId', { unique: false });
          commStore.createIndex('by_allocation', 'packageAllocationId', { unique: false });
          commStore.createIndex('by_type', 'commissionType', { unique: false });
        }

        // 21. Accounting Settlements store (v6) - Member Payouts & Government Tax Remittances
        if (!db.objectStoreNames.contains('accountingSettlements')) {
          const settStore = db.createObjectStore('accountingSettlements', { keyPath: 'id' });
          settStore.createIndex('by_idempotencyKey', 'idempotencyKey', { unique: true });
          settStore.createIndex('by_target', 'targetType', { unique: false });
          settStore.createIndex('by_customer', 'customerId', { unique: false });
        }

        // 22. Accounting Audit Logs store (v6) - Immutable audit trail for allocations, pass-ups & settlements
        if (!db.objectStoreNames.contains('accountingAuditLogs')) {
          const auditStore = db.createObjectStore('accountingAuditLogs', { keyPath: 'id' });
          auditStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        }

        // 23. Matrix Trees store (v7) - Configurable matrix structure per tree
        if (!db.objectStoreNames.contains('matrixTrees')) {
          db.createObjectStore('matrixTrees', { keyPath: 'id' });
        }

        // 24. Matrix Placement History store (v7) - Full immutable audit history for placements & moves
        if (!db.objectStoreNames.contains('matrixPlacementHistory')) {
          const histStore = db.createObjectStore('matrixPlacementHistory', { keyPath: 'id' });
          histStore.createIndex('by_customer', 'customerId', { unique: false });
          histStore.createIndex('by_tree', 'treeId', { unique: false });
          histStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        }

        // 25. Commission Rule Configs store (v7) - Active versioned commission rules configuration
        if (!db.objectStoreNames.contains('commissionRuleConfigs')) {
          db.createObjectStore('commissionRuleConfigs', { keyPath: 'id' });
        }

        // 26. Commission Config History store (v7) - Immutable change log of % / fixed amount / effective date edits
        if (!db.objectStoreNames.contains('commissionConfigHistory')) {
          const cfgHistStore = db.createObjectStore('commissionConfigHistory', { keyPath: 'id' });
          cfgHistStore.createIndex('by_version', 'version', { unique: false });
          cfgHistStore.createIndex('by_effectiveDate', 'effectiveDate', { unique: false });
          cfgHistStore.createIndex('by_changedAt', 'changedAt', { unique: false });
        }

        // 27. System Counters store (v8) - Atomic sequential number counters (ORD-YYYYMMDD-NNN, INQ, VCH, SET, PUR, INV)
        if (!db.objectStoreNames.contains('systemCounters')) {
          db.createObjectStore('systemCounters', { keyPath: 'key' });
        }

        // 28. Business Rules store (v8) - Unified F/B/C packages, C Rank, Binary L/R, GPG, Tokens, Entitlements & Release schedule
        if (!db.objectStoreNames.contains('businessRules')) {
          db.createObjectStore('businessRules', { keyPath: 'id' });
        }

        // 29. Business Rule History store (v8) - Immutable audit trail of BusinessRuleConfig changes
        if (!db.objectStoreNames.contains('businessRuleHistory')) {
          const brHist = db.createObjectStore('businessRuleHistory', { keyPath: 'id' });
          brHist.createIndex('by_version', 'version', { unique: false });
          brHist.createIndex('by_effectiveDate', 'effectiveDate', { unique: false });
        }

        // 30. Binary Nodes store (v8) - Left / Right Binary Tree slots, leg counts & carry-forward BV
        if (!db.objectStoreNames.contains('binaryNodes')) {
          const binStore = db.createObjectStore('binaryNodes', { keyPath: 'id' });
          binStore.createIndex('by_parent', 'parentNodeId', { unique: false });
          binStore.createIndex('by_sponsor', 'sponsorCustomerId', { unique: false });
          binStore.createIndex('by_serial', 'customerSerial', { unique: false });
        }

        // 31. Binary Match Logs store (v8) - L/R pair matching calculation & carry-forward ledger
        if (!db.objectStoreNames.contains('binaryMatchLogs')) {
          const bmStore = db.createObjectStore('binaryMatchLogs', { keyPath: 'id' });
          bmStore.createIndex('by_beneficiary', 'beneficiaryCustomerId', { unique: false });
          bmStore.createIndex('by_createdAt', 'createdAt', { unique: false });
        }

        // 32. Commission Adjustments store (v8) - Manual credit/debit adjustments with mandatory audit reason
        if (!db.objectStoreNames.contains('commissionAdjustments')) {
          const adjStore = db.createObjectStore('commissionAdjustments', { keyPath: 'id' });
          adjStore.createIndex('by_customer', 'customerId', { unique: false });
          adjStore.createIndex('by_createdAt', 'createdAt', { unique: false });
        }

        // 33. GPG Monthly States store (v8) - Personal vs Team monthly mode & next-month switch queue
        if (!db.objectStoreNames.contains('gpgMonthlyStates')) {
          const gpgStore = db.createObjectStore('gpgMonthlyStates', { keyPath: 'id' });
          gpgStore.createIndex('by_customer', 'customerId', { unique: false });
          gpgStore.createIndex('by_month', 'monthKey', { unique: false });
        }

        // 34. Token Wallets store (v8) - Non-expiring Cash Counter withdrawal-only token balances
        if (!db.objectStoreNames.contains('tokenWallets')) {
          db.createObjectStore('tokenWallets', { keyPath: 'id' });
        }

        // 35. Token Vouchers store (v8) - Redeemable Cash Counter token vouchers
        if (!db.objectStoreNames.contains('tokenVouchers')) {
          const tvStore = db.createObjectStore('tokenVouchers', { keyPath: 'id' });
          tvStore.createIndex('by_customer', 'customerId', { unique: false });
          tvStore.createIndex('by_voucherCode', 'voucherCode', { unique: true });
        }

        // 36. Entitlement Ledgers store (v8) - Per-customer F/B/C product quotas & historical price locks
        if (!db.objectStoreNames.contains('entitlementLedgers')) {
          const entStore = db.createObjectStore('entitlementLedgers', { keyPath: 'id' });
          entStore.createIndex('by_customer', 'customerId', { unique: false });
        }

        // 37. Trade Inquiries store (v8) - Persistent store portal wholesale trade inquiries
        if (!db.objectStoreNames.contains('tradeInquiries')) {
          const inqStore = db.createObjectStore('tradeInquiries', { keyPath: 'id' });
          inqStore.createIndex('by_createdAt', 'createdAt', { unique: false });
        }
      };

      const attachLifecycle = (db: IDBDatabase) => {
        db.onversionchange = () => {
          try {
            db.close();
          } catch {}
          if (this.db === db) {
            this.db = null;
            this.isConnecting = null;
          }
        };
        db.onclose = () => {
          if (this.db === db) {
            this.db = null;
            this.isConnecting = null;
          }
        };
      };

      const openWithVersion = (targetVersion: number | undefined, allowRepair: boolean) => {
        let request: IDBOpenDBRequest;
        try {
          request =
            targetVersion !== undefined
              ? indexedDB.open(this.dbName, targetVersion)
              : indexedDB.open(this.dbName);
        } catch (openErr) {
          this.isConnecting = null;
          this.db = null;
          reject(openErr);
          return;
        }

        request.onupgradeneeded = applyUpgrade;

        request.onsuccess = () => {
          const db = request.result;
          const missingStores = ClothingDatabase.REQUIRED_OBJECT_STORES.filter(
            (name) => !db.objectStoreNames.contains(name)
          );
          if (missingStores.length > 0 && allowRepair) {
            const nextVersion = db.version + 1;
            try {
              db.close();
            } catch {}
            this.dbVersion = nextVersion;
            openWithVersion(nextVersion, false);
            return;
          }
          attachLifecycle(db);
          this.dbVersion = db.version;
          this.db = db;
          resolve(db);
        };

        request.onblocked = () => {
          console.warn(`[IndexedDB] Upgrade for "${this.dbName}" blocked by another open tab.`);
          this.isConnecting = null;
          this.db = null;
          reject(new Error('Database upgrade is blocked by another open tab. Please close other tabs and retry.'));
        };

        request.onerror = () => {
          const err = request.error;
          if (allowRepair && err?.name === 'VersionError') {
            openWithVersion(undefined, true);
            return;
          }
          this.isConnecting = null;
          this.db = null;
          reject(err);
        };
      };

      openWithVersion(this.dbVersion, true);
    });

    return this.isConnecting;
  }

  // --------------------------------------------------------------------------
  // PRODUCTS & VARIANTS
  // --------------------------------------------------------------------------

  async getAllProducts(): Promise<ClothingProduct[]> {
    if (this.inFlightProductsRead) {
      return this.inFlightProductsRead;
    }
    const readPromise = (async () => {
      const db = await this.getDb();
      return new Promise<ClothingProduct[]>((resolve, reject) => {
        const tx = db.transaction('products', 'readonly');
        const store = tx.objectStore('products');
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
    })().finally(() => {
      this.inFlightProductsRead = null;
    });
    this.inFlightProductsRead = readPromise;
    return readPromise;
  }

  async getProduct(id: string): Promise<ClothingProduct | undefined> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('products', 'readonly');
      const store = tx.objectStore('products');
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async saveProduct(product: ClothingProduct): Promise<void> {
    const db = await this.getDb();
    // Recompute totalStock from variants
    const totalStock = product.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    const updated: ClothingProduct = {
      ...product,
      totalStock,
      updatedAt: new Date().toISOString(),
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction('products', 'readwrite');
      const store = tx.objectStore('products');
      const request = store.put(updated);
      request.onsuccess = () => {
        notifyDbUpdated('products');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  async deleteProduct(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('products', 'readwrite');
      const store = tx.objectStore('products');
      const request = store.delete(id);
      request.onsuccess = () => {
        notifyDbUpdated('products');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  // --------------------------------------------------------------------------
  // ATOMIC CASH SALE & INVENTORY REDUCTION
  // --------------------------------------------------------------------------

  async processCashSale(
    saleData: Omit<CashSale, 'id' | 'timestamp' | 'status'>,
    allowNegativeStock: boolean = false
  ): Promise<{ success: boolean; sale?: CashSale; error?: string }> {
    const db = await this.getDb();
    const timestamp = new Date().toISOString();
    const saleId = saleData.orderId
      ? `sale-order-${saleData.orderId}`
      : `sale-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    return new Promise((resolve) => {
      const storesToLock = saleData.orderId
        ? ['products', 'sales', 'stockMovements', 'centralOrders']
        : ['products', 'sales', 'stockMovements'];
      const tx = db.transaction(storesToLock, 'readwrite');
      const productStore = tx.objectStore('products');
      const salesStore = tx.objectStore('sales');
      const movementStore = tx.objectStore('stockMovements');
      const orderStore = saleData.orderId ? tx.objectStore('centralOrders') : null;

      const sale: CashSale = {
        ...saleData,
        id: saleId,
        timestamp,
        status: 'completed',
      };

      // Step 1: Pre-flight checks (Idempotency + Order Status validation if linked to an order)
      const preflightChecks: Promise<any>[] = [];

      if (saleData.orderId && orderStore) {
        // Pre-flight check: ensure sale does not already exist
        preflightChecks.push(
          new Promise<void>((res, rej) => {
            const checkSaleReq = salesStore.get(saleId);
            checkSaleReq.onsuccess = () => {
              if (checkSaleReq.result) {
                rej(new Error(`Order #${saleData.orderNumber || saleData.orderId} has already been billed under invoice #${checkSaleReq.result.invoiceNumber}.`));
              } else {
                res();
              }
            };
            checkSaleReq.onerror = () => rej(checkSaleReq.error);
          })
        );

        // Pre-flight check: ensure order exists, is not already invoiced, and is Approved or Dispatched
        preflightChecks.push(
          new Promise<CentralOrder>((res, rej) => {
            const ordReq = orderStore.get(saleData.orderId!);
            ordReq.onsuccess = () => {
              const order: CentralOrder = ordReq.result;
              if (!order) {
                rej(new Error(`Central order "${saleData.orderId}" not found in database.`));
              } else if (order.invoiceNumber) {
                rej(new Error(`Order #${order.orderNumber} already has Invoice #${order.invoiceNumber}.`));
              } else if (order.status !== 'Approved' && order.status !== 'Dispatched') {
                rej(new Error(`Order #${order.orderNumber} cannot be billed. Only "Approved" or "Dispatched" orders can reach billing. Current status: "${order.status}".`));
              } else {
                res(order);
              }
            };
            ordReq.onerror = () => rej(ordReq.error);
          })
        );
      }

      // Step 2: Pre-fetch and check all products involved
      const productRequests: Promise<{ product: ClothingProduct; item: SaleLineItem }>[] = [];

      for (const item of sale.items) {
        const pReq = new Promise<{ product: ClothingProduct; item: SaleLineItem }>((res, rej) => {
          const req = productStore.get(item.productId);
          req.onsuccess = () => {
            if (!req.result) {
              rej(new Error(`Product "${item.productName}" not found in database.`));
            } else {
              res({ product: req.result, item });
            }
          };
          req.onerror = () => rej(req.error);
        });
        productRequests.push(pReq);
      }

      Promise.all([Promise.all(preflightChecks), Promise.all(productRequests)])
        .then(([preflightResults, resolvedItems]) => {
          const linkedCentralOrder: CentralOrder | undefined =
            saleData.orderId && preflightResults ? (preflightResults[1] as CentralOrder | undefined) : undefined;
          const alreadyDeductedOnDispatch = Boolean(linkedCentralOrder?.dispatchDeducted);

          if (!alreadyDeductedOnDispatch) {
            // Verify stock for all items BEFORE mutating anything
            for (const { product, item } of resolvedItems) {
              const variant = product.variants.find((v) => v.id === item.variantId);
              if (!variant) {
                tx.abort();
                resolve({
                  success: false,
                  error: `Variant (${item.size} / ${item.color}) for "${product.name}" not found.`,
                });
                return;
              }

              if (!allowNegativeStock && variant.stock < item.quantity) {
                tx.abort();
                resolve({
                  success: false,
                  error: `Insufficient stock for "${product.name}" (${item.size} / ${item.color}). Requested: ${item.quantity}, Available: ${variant.stock}`,
                });
                return;
              }
            }

            // Step 3: Mutate stock and write movements
            const updatedProductsMap = new Map<string, ClothingProduct>();

            for (const { product, item } of resolvedItems) {
              if (!item.imageUrl && product.imageUrl) {
                item.imageUrl = product.imageUrl;
              }
              const currentProd = updatedProductsMap.get(product.id) || product;
              const variantIndex = currentProd.variants.findIndex((v) => v.id === item.variantId);
              const variant = currentProd.variants[variantIndex];

              const stockBefore = variant.stock;
              const stockAfter = stockBefore - item.quantity;

              const updatedVariant: ProductVariant = {
                ...variant,
                stock: stockAfter,
              };

              const updatedVariants = [...currentProd.variants];
              updatedVariants[variantIndex] = updatedVariant;

              const updatedProduct: ClothingProduct = {
                ...currentProd,
                variants: updatedVariants,
                totalStock: updatedVariants.reduce((s, v) => s + v.stock, 0),
                updatedAt: timestamp,
              };

              updatedProductsMap.set(product.id, updatedProduct);

              // Record stock movement
              const movement: StockMovement = {
                id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                productId: product.id,
                variantId: variant.id,
                productName: product.name,
                sku: variant.sku,
                size: variant.size,
                color: variant.color,
                type: 'cash_sale',
                quantityDelta: -item.quantity,
                stockBefore,
                stockAfter,
                referenceId: sale.invoiceNumber,
                reason: sale.orderNumber
                  ? `Order Billing #${sale.orderNumber} (Invoice #${sale.invoiceNumber})`
                  : `Cash Sale Invoice #${sale.invoiceNumber}`,
                timestamp,
                billingCounterId: sale.billingCounterId,
                performedBy: sale.staffName,
              };
              movementStore.put(movement);
            }

            // Save all updated products
            for (const p of updatedProductsMap.values()) {
              productStore.put(p);
            }
          }

          // Step 4: If linked to central order, atomically update order invoice & dispatchDeducted guard
          if (saleData.orderId && orderStore && linkedCentralOrder) {
            const updatedOrder: CentralOrder = {
              ...linkedCentralOrder,
              status: linkedCentralOrder.status === 'Dispatched' ? 'Dispatched' : 'Billed',
              dispatchDeducted: true,
              dispatchDeductedAt: linkedCentralOrder.dispatchDeductedAt || timestamp,
              invoiceNumber: sale.invoiceNumber,
              billedDate: timestamp,
              billedByStaff: sale.staffName || 'Admin POS Desk',
              billingCounterId: sale.billingCounterId || 'POS-MAIN-01',
              auditTrail: [
                ...(linkedCentralOrder.auditTrail || []),
                {
                  timestamp,
                  action: alreadyDeductedOnDispatch
                    ? 'POS Invoice Linked (Stock Already Deducted at Dispatch)'
                    : 'Finalized Billing via POS Cash Counter',
                  performedBy: sale.staffName || 'Admin POS Desk',
                  counterId: sale.billingCounterId || 'POS-MAIN-01',
                  details: `Issued Invoice #${sale.invoiceNumber}. ${alreadyDeductedOnDispatch ? 'Skipped duplicate stock deduction (dispatchDeducted=true).' : `Deducted variant stock across ${sale.items.length} line items.`} Grand Total: NPR ${sale.grandTotal}.`,
                },
              ],
            };
            orderStore.put(updatedOrder);
          }

          // Save Sale Record
          salesStore.put(sale);
        })
        .catch((err) => {
          tx.abort();
          resolve({ success: false, error: err.message || 'Database error during sale processing' });
        });

      tx.oncomplete = () => {
        notifyDbUpdated('sales');
        notifyDbUpdated('products');
        if (saleData.orderId) {
          notifyDbUpdated('centralOrders');
        }
        resolve({ success: true, sale });
      };

      tx.onerror = () => {
        resolve({
          success: false,
          error: tx.error?.message || 'Transaction aborted or failed.',
        });
      };
    });
  }

  // --------------------------------------------------------------------------
  // ATOMIC SALE REVERSAL / REFUND (RESTORES STOCK)
  // --------------------------------------------------------------------------

  async reverseSale(
    saleId: string,
    reason: string
  ): Promise<{ success: boolean; error?: string }> {
    const db = await this.getDb();
    const timestamp = new Date().toISOString();

    return new Promise((resolve) => {
      const tx = db.transaction(['products', 'sales', 'stockMovements'], 'readwrite');
      const salesStore = tx.objectStore('sales');
      const productStore = tx.objectStore('products');
      const movementStore = tx.objectStore('stockMovements');

      const saleReq = salesStore.get(saleId);

      saleReq.onsuccess = () => {
        const sale: CashSale = saleReq.result;
        if (!sale) {
          tx.abort();
          resolve({ success: false, error: 'Sale record not found.' });
          return;
        }

        if (sale.status !== 'completed') {
          tx.abort();
          resolve({
            success: false,
            error: `Sale has already been marked as ${sale.status}.`,
          });
          return;
        }

        // Update sale record
        sale.status = 'refunded';
        sale.reversalReason = reason;
        sale.reversedAt = timestamp;
        salesStore.put(sale);

        // Restore stock for all items
        for (const item of sale.items) {
          const prodReq = productStore.get(item.productId);
          prodReq.onsuccess = () => {
            const product: ClothingProduct = prodReq.result;
            if (product) {
              const vIdx = product.variants.findIndex((v) => v.id === item.variantId);
              if (vIdx !== -1) {
                const variant = product.variants[vIdx];
                const stockBefore = variant.stock;
                const stockAfter = stockBefore + item.quantity;

                const updatedVariant = { ...variant, stock: stockAfter };
                const updatedVariants = [...product.variants];
                updatedVariants[vIdx] = updatedVariant;

                const updatedProduct: ClothingProduct = {
                  ...product,
                  variants: updatedVariants,
                  totalStock: updatedVariants.reduce((s, v) => s + v.stock, 0),
                  updatedAt: timestamp,
                };
                productStore.put(updatedProduct);

                // Stock movement log
                const movement: StockMovement = {
                  id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  productId: product.id,
                  variantId: variant.id,
                  productName: product.name,
                  sku: variant.sku,
                  size: variant.size,
                  color: variant.color,
                  type: 'sale_refund',
                  quantityDelta: +item.quantity,
                  stockBefore,
                  stockAfter,
                  referenceId: sale.invoiceNumber,
                  reason: `Sale Reversal: ${reason}`,
                  timestamp,
                };
                movementStore.put(movement);
              }
            }
          };
        }
      };

      tx.oncomplete = () => resolve({ success: true });
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Reversal failed.' });
    });
  }

  // --------------------------------------------------------------------------
  // ATOMIC STOCK PURCHASE & STOCK ADJUSTMENT
  // --------------------------------------------------------------------------

  async recordPurchase(
    purchase: Omit<PurchaseRecord, 'id' | 'createdAt'>
  ): Promise<{ success: boolean; purchase?: PurchaseRecord; error?: string }> {
    const db = await this.getDb();
    const timestamp = new Date().toISOString();
    const purchaseId = `pur-${Date.now()}`;

    return new Promise((resolve) => {
      const tx = db.transaction(['products', 'purchases', 'stockMovements', 'suppliers'], 'readwrite');
      const purchaseStore = tx.objectStore('purchases');
      const productStore = tx.objectStore('products');
      const movementStore = tx.objectStore('stockMovements');
      const supplierStore = tx.objectStore('suppliers');

      const fullPurchase: PurchaseRecord = {
        ...purchase,
        id: purchaseId,
        createdAt: timestamp,
      };

      purchaseStore.put(fullPurchase);

      // Update supplier purchase total
      if (purchase.supplierName) {
        const suppReq = supplierStore.getAll();
        suppReq.onsuccess = () => {
          const supps: WholesaleSupplier[] = suppReq.result || [];
          const matched = supps.find(
            (s) => s.name.trim().toLowerCase() === purchase.supplierName.trim().toLowerCase()
          );
          if (matched) {
            matched.totalPurchasedNpr = (matched.totalPurchasedNpr || 0) + fullPurchase.totalCost;
            supplierStore.put(matched);
          }
        };
      }

      // Consolidate products and avoid race conditions across multiple items
      const distinctProductIds = Array.from(new Set(purchase.items.map((i) => i.productId)));
      const productsMap = new Map<string, ClothingProduct>();
      let loadedCount = 0;

      const processStockIncrements = () => {
        for (const item of purchase.items) {
          const product = productsMap.get(item.productId);
          if (!product) continue;

          if (!Array.isArray(product.variants)) {
            product.variants = [];
          }

          // Match variant:
          // 1. By ID
          // 2. Or by size and color match
          // 3. Or single variant fallback
          let vIdx = product.variants.findIndex((v) => v.id === item.variantId);
          if (vIdx === -1 && item.size && item.color) {
            vIdx = product.variants.findIndex(
              (v) =>
                v.size.trim().toLowerCase() === item.size.trim().toLowerCase() &&
                v.color.trim().toLowerCase() === item.color.trim().toLowerCase()
            );
          }
          if (vIdx === -1 && product.variants.length === 1 && !item.variantId) {
            vIdx = 0;
          }

          let variant: ProductVariant;
          let stockBefore = 0;

          if (vIdx !== -1) {
            variant = product.variants[vIdx];
            stockBefore = variant.stock || 0;
            variant.stock = stockBefore + item.quantity;
          } else {
            // Support non-variant or new variant creation
            const newVarId = item.variantId || `var-${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            variant = {
              id: newVarId,
              size: item.size || 'Free Size',
              color: item.color || 'Standard',
              sku: item.sku || `${product.sku || 'SKU'}-${(item.size || 'STD').toUpperCase()}`,
              stock: item.quantity,
            };
            product.variants.push(variant);
            stockBefore = 0;
          }

          const stockAfter = variant.stock;
          product.totalStock = product.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
          product.updatedAt = timestamp;

          // Record stock movement
          const movement: StockMovement = {
            id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            productId: product.id,
            variantId: variant.id,
            productName: product.name,
            sku: variant.sku,
            size: variant.size,
            color: variant.color,
            type: 'purchase',
            quantityDelta: +item.quantity,
            stockBefore,
            stockAfter,
            referenceId: fullPurchase.purchaseNumber,
            reason: `Stock Purchase: ${purchase.supplierName || 'Mill Supplier'}`,
            timestamp,
          };
          movementStore.put(movement);
        }

        // Put all modified products atomically
        for (const prod of productsMap.values()) {
          productStore.put(prod);
        }
      };

      if (distinctProductIds.length === 0) {
        // No items in purchase
      } else {
        for (const pId of distinctProductIds) {
          const pReq = productStore.get(pId);
          pReq.onsuccess = () => {
            if (pReq.result) {
              productsMap.set(pId, pReq.result);
            }
            loadedCount++;
            if (loadedCount === distinctProductIds.length) {
              processStockIncrements();
            }
          };
          pReq.onerror = () => {
            loadedCount++;
            if (loadedCount === distinctProductIds.length) {
              processStockIncrements();
            }
          };
        }
      }

      tx.oncomplete = () => {
        notifyDbUpdated('products');
        notifyDbUpdated('purchases');
        notifyDbUpdated('stockMovements');
        resolve({ success: true, purchase: fullPurchase });
      };
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Purchase entry failed.' });
    });
  }

  async recordStockAdjustment(
    productId: string,
    variantId: string,
    delta: number,
    type: 'adjustment' | 'damaged' | 'purchase_return',
    reason: string
  ): Promise<{ success: boolean; error?: string }> {
    const db = await this.getDb();
    const timestamp = new Date().toISOString();

    return new Promise((resolve) => {
      const tx = db.transaction(['products', 'stockMovements'], 'readwrite');
      const productStore = tx.objectStore('products');
      const movementStore = tx.objectStore('stockMovements');

      const prodReq = productStore.get(productId);
      prodReq.onsuccess = () => {
        const product: ClothingProduct = prodReq.result;
        if (!product) {
          tx.abort();
          resolve({ success: false, error: 'Product not found.' });
          return;
        }

        const vIdx = product.variants.findIndex((v) => v.id === variantId);
        if (vIdx === -1) {
          tx.abort();
          resolve({ success: false, error: 'Variant not found.' });
          return;
        }

        const variant = product.variants[vIdx];
        const stockBefore = variant.stock;
        const stockAfter = stockBefore + delta;

        if (stockAfter < 0) {
          tx.abort();
          resolve({ success: false, error: `Stock cannot become negative (${stockAfter}).` });
          return;
        }

        const updatedVariant = { ...variant, stock: stockAfter };
        const updatedVariants = [...product.variants];
        updatedVariants[vIdx] = updatedVariant;

        const updatedProduct: ClothingProduct = {
          ...product,
          variants: updatedVariants,
          totalStock: updatedVariants.reduce((s, v) => s + v.stock, 0),
          updatedAt: timestamp,
        };
        productStore.put(updatedProduct);

        const movement: StockMovement = {
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          sku: variant.sku,
          size: variant.size,
          color: variant.color,
          type,
          quantityDelta: delta,
          stockBefore,
          stockAfter,
          referenceId: 'ADJUSTMENT',
          reason,
          timestamp,
        };
        movementStore.put(movement);
      };

      tx.oncomplete = () => resolve({ success: true });
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Adjustment failed.' });
    });
  }

  // --------------------------------------------------------------------------
  // QUERIES FOR SALES, PURCHASES, MOVEMENTS, SETTINGS
  // --------------------------------------------------------------------------

  async getAllSales(): Promise<CashSale[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sales', 'readonly');
      const store = tx.objectStore('sales');
      const request = store.getAll();
      request.onsuccess = () => {
        // Return latest first
        const sales: CashSale[] = request.result || [];
        sales.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        resolve(sales);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getSale(id: string): Promise<CashSale | undefined> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sales', 'readonly');
      const store = tx.objectStore('sales');
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async registerCustomerWithAuth(data: {
    name: string;
    businessName?: string;
    phone?: string;
    address?: string;
    category: CustomerCategory;
    password?: string;
  }): Promise<{ success: boolean; customer: WholesaleCustomer; serialNumber: string; error?: string }> {
    try {
      const res = await this.createCustomerWithSerial({
        name: data.name,
        businessName: data.businessName,
        phone: data.phone,
        address: data.address,
        category: data.category,
        customPassword: data.password,
        approvalStatus: 'approved',
        status: 'active',
      });
      return {
        success: true,
        customer: res.customer,
        serialNumber: res.serialNumber,
      };
    } catch (err: any) {
      return {
        success: false,
        customer: null as any,
        serialNumber: '',
        error: err?.message || 'Customer registration failed',
      };
    }
  }

  async getAllPurchases(): Promise<PurchaseRecord[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('purchases', 'readonly');
      const store = tx.objectStore('purchases');
      const request = store.getAll();
      request.onsuccess = () => {
        const purchases: PurchaseRecord[] = request.result || [];
        purchases.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        resolve(purchases);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getAllStockMovements(): Promise<StockMovement[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('stockMovements', 'readonly');
      const store = tx.objectStore('stockMovements');
      const request = store.getAll();
      request.onsuccess = () => {
        const movements: StockMovement[] = request.result || [];
        movements.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        resolve(movements);
      };
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Read-only cursor-based pagination for high-volume sales history (uses existing by_timestamp index).
   */
  async getSalesPage(options: { limit?: number; offset?: number } = {}): Promise<{
    items: CashSale[];
    hasMore: boolean;
  }> {
    const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 50)));
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sales', 'readonly');
      const store = tx.objectStore('sales');
      const source = store.indexNames.contains('by_timestamp') ? store.index('by_timestamp') : store;
      const items: CashSale[] = [];
      let skipped = 0;
      let hasMore = false;
      const req = source.openCursor(null, 'prev');
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ items, hasMore: false });
          return;
        }
        if (skipped < offset) {
          skipped++;
          cursor.continue();
          return;
        }
        if (items.length < limit) {
          items.push(cursor.value as CashSale);
          cursor.continue();
          return;
        }
        hasMore = true;
        resolve({ items, hasMore });
      };
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Read-only cursor-based pagination for stock movements ledger (uses existing by_timestamp index).
   */
  async getStockMovementsPage(options: { limit?: number; offset?: number } = {}): Promise<{
    items: StockMovement[];
    hasMore: boolean;
  }> {
    const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 50)));
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('stockMovements', 'readonly');
      const store = tx.objectStore('stockMovements');
      const source = store.indexNames.contains('by_timestamp') ? store.index('by_timestamp') : store;
      const items: StockMovement[] = [];
      let skipped = 0;
      let hasMore = false;
      const req = source.openCursor(null, 'prev');
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ items, hasMore: false });
          return;
        }
        if (skipped < offset) {
          skipped++;
          cursor.continue();
          return;
        }
        if (items.length < limit) {
          items.push(cursor.value as StockMovement);
          cursor.continue();
          return;
        }
        hasMore = true;
        resolve({ items, hasMore });
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getSettings(): Promise<AppSettings> {
    const db = await this.getDb();
    return new Promise((resolve) => {
      const tx = db.transaction('appSettings', 'readonly');
      const store = tx.objectStore('appSettings');
      const request = store.get('main');
      request.onsuccess = () => {
        if (request.result) {
          resolve(request.result);
        } else {
          // Default settings (clean India/INR settings in cleanTestMode; preserve legacy defaults otherwise)
          const defaultSettings: AppSettings = this.cleanTestMode
            ? getCleanTestAppSettings()
            : {
                id: 'main',
                businessName: 'Vanguard Wholesale',
                tradingName: 'Vanguard Wholesale',
                panVatNumber: '601234567',
                address: 'New Road Garment Hub, Kathmandu, Nepal',
                phone: '+977-1-4220000',
                email: 'contact@vanguardwholesale.com',
                currency: 'NPR',
                currencySymbol: 'रू',
                invoicePrefix: 'INV-2026-',
                invoiceFooterNote: 'Thank you for your business. Wholesale goods sold in cash terms.',
                taxEnabled: true,
                defaultVatPercent: 13,
                allowNegativeStock: false,
                defaultLowStockThreshold: 15,
                thermalPrinterWidth: '80mm',
              };
          // Persist default
          this.saveSettings(defaultSettings).catch(console.error);
          resolve(defaultSettings);
        }
      };
      request.onerror = () => {
        // Fallback default
        resolve(
          this.cleanTestMode
            ? getCleanTestAppSettings()
            : {
                id: 'main',
                businessName: 'Vanguard Wholesale',
                tradingName: 'Vanguard Wholesale',
                panVatNumber: '601234567',
                address: 'New Road Garment Hub, Kathmandu, Nepal',
                phone: '+977-1-4220000',
                email: 'contact@vanguardwholesale.com',
                currency: 'NPR',
                currencySymbol: 'रू',
                invoicePrefix: 'INV-2026-',
                invoiceFooterNote: 'Thank you for your business. Wholesale goods sold in cash terms.',
                taxEnabled: true,
                defaultVatPercent: 13,
                allowNegativeStock: false,
                defaultLowStockThreshold: 15,
                thermalPrinterWidth: '80mm',
              }
        );
      };
    });
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('appSettings', 'readwrite');
      const store = tx.objectStore('appSettings');
      const request = store.put(settings);
      request.onsuccess = () => {
        notifyDbUpdated('settings');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveSale(sale: CashSale): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sales', 'readwrite');
      const store = tx.objectStore('sales');
      const request = store.put(sale);
      request.onsuccess = () => {
        notifyDbUpdated('sales');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  async savePurchase(purchase: PurchaseRecord): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('purchases', 'readwrite');
      const store = tx.objectStore('purchases');
      const request = store.put(purchase);
      request.onsuccess = () => {
        notifyDbUpdated('purchases');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  async isOwnerPinConfigured(): Promise<boolean> {
    const stgs = await this.getSettings();
    return Boolean(stgs.ownerPinHash && stgs.ownerPinHash.trim().length > 0);
  }

  async verifyOwnerPin(pin: string): Promise<boolean> {
    const stgs = await this.getSettings();
    if (!stgs.ownerPinHash) return false;
    const trimmed = pin.trim();
    if (!trimmed) return false;

    // 1. Verify salted hash
    const saltedHash = await hashOwnerPin(trimmed);
    if (saltedHash === stgs.ownerPinHash) {
      return true;
    }

    // 2. Backward compatibility: check unsalted SHA-256 if previously stored
    const enc = new TextEncoder();
    const rawBuffer = await crypto.subtle.digest('SHA-256', enc.encode(trimmed));
    const rawHash = Array.from(new Uint8Array(rawBuffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
    if (rawHash === stgs.ownerPinHash) {
      // Seamlessly upgrade database to salted hash
      await this.setOwnerPin(trimmed);
      return true;
    }

    // 3. Backward compatibility: check secondary salt if previously stored
    const legacySaltBuffer = await crypto.subtle.digest('SHA-256', enc.encode(`${trimmed}::pin_salt::local_lock`));
    const legacySaltHash = Array.from(new Uint8Array(legacySaltBuffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
    if (legacySaltHash === stgs.ownerPinHash) {
      await this.setOwnerPin(trimmed);
      return true;
    }

    return false;
  }

  async setOwnerPin(pin: string): Promise<void> {
    const trimmed = pin.trim();
    if (trimmed.length < 4) {
      throw new Error('Master Terminal PIN must be at least 4 digits or characters.');
    }
    const hash = await hashOwnerPin(trimmed);
    const stgs = await this.getSettings();
    await this.saveSettings({ ...stgs, ownerPinHash: hash });
  }

  async removeOwnerPin(): Promise<void> {
    const stgs = await this.getSettings();
    const updated = { ...stgs };
    delete updated.ownerPinHash;
    await this.saveSettings(updated);
  }

  // --------------------------------------------------------------------------
  // CUSTOMERS (v2)
  // --------------------------------------------------------------------------

  async getAllCustomers(): Promise<WholesaleCustomer[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('customers', 'readonly');
      const store = tx.objectStore('customers');
      const request = store.getAll();
      request.onsuccess = () => {
        const list: WholesaleCustomer[] = request.result || [];
        list.sort((a, b) => a.name.localeCompare(b.name));
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveCustomer(customer: WholesaleCustomer): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('customers', 'readwrite');
      const store = tx.objectStore('customers');
      const request = store.put(customer);
      request.onsuccess = () => {
        notifyDbUpdated('customers');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  async deleteCustomer(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('customers', 'readwrite');
      const store = tx.objectStore('customers');
      const request = store.delete(id);
      request.onsuccess = () => {
        notifyDbUpdated('customers');
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getCustomer(id: string): Promise<WholesaleCustomer | undefined> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('customers', 'readonly');
      const store = tx.objectStore('customers');
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getCustomerBySerial(serialNumber: string): Promise<WholesaleCustomer | undefined> {
    const norm = serialNumber.trim().toUpperCase();
    const all = await this.getAllCustomers();
    return all.find((c) => c.serialNumber?.toUpperCase() === norm);
  }

  /**
   * RECORD CONFIRMED BILL PAYMENT & UPDATE CATEGORY RECORDS & LIMITS
   * Requirement:
   * - Never mark a bill as paid without a confirmed payment record / reference.
   * - Prevent duplicate transactions and update relevant customer's category-wise totals.
   */
  async recordBillPayment(
    saleId: string,
    paymentData: {
      amount: number;
      paymentMethod: string;
      reference: string;
      notes?: string;
      staffName?: string;
    }
  ): Promise<{ success: boolean; error?: string; sale?: CashSale }> {
    if (!paymentData.reference || !paymentData.reference.trim()) {
      return {
        success: false,
        error: 'Confirmed payment reference is required. Bills cannot be marked paid without a valid payment reference.',
      };
    }
    if (!paymentData.amount || paymentData.amount <= 0) {
      return { success: false, error: 'Payment amount must be greater than zero.' };
    }

    const db = await this.getDb();
    const timestamp = new Date().toISOString();

    return new Promise((resolve) => {
      const tx = db.transaction(['sales', 'customers', 'centralOrders'], 'readwrite');
      const salesStore = tx.objectStore('sales');
      const customerStore = tx.objectStore('customers');
      const orderStore = tx.objectStore('centralOrders');

      const saleReq = salesStore.get(saleId);
      saleReq.onsuccess = () => {
        const sale: CashSale = saleReq.result;
        if (!sale) {
          tx.abort();
          resolve({ success: false, error: 'Sale / invoice record not found.' });
          return;
        }

        if (sale.status === 'refunded' || sale.status === 'cancelled') {
          tx.abort();
          resolve({
            success: false,
            error: `Cannot record payment on a sale invoice that is ${sale.status}.`,
          });
          return;
        }

        const totalRequired = sale.grandTotal || 0;
        const currentPaid = sale.amountPaid || 0;

        if (sale.paymentStatus === 'paid' || currentPaid >= totalRequired) {
          tx.abort();
          resolve({
            success: false,
            error: `Invoice #${sale.invoiceNumber} is already fully paid. No further payments can be recorded.`,
          });
          return;
        }

        const remainingBalance = Math.max(0, totalRequired - currentPaid);
        if (paymentData.amount > remainingBalance) {
          tx.abort();
          resolve({
            success: false,
            error: `Payment amount (NPR ${paymentData.amount.toLocaleString()}) exceeds the remaining balance due (NPR ${remainingBalance.toLocaleString()}).`,
          });
          return;
        }

        const newAmountPaid = currentPaid + paymentData.amount;
        const isFullyPaid = newAmountPaid >= totalRequired;

        const updatedSale: CashSale = {
          ...sale,
          paymentStatus: isFullyPaid ? 'paid' : 'partial',
          amountPaid: newAmountPaid,
          paymentConfirmedAt: timestamp,
          paymentReference: paymentData.reference.trim(),
          paymentMethodRecorded: paymentData.paymentMethod,
          paymentNotes: paymentData.notes ? paymentData.notes.trim() : sale.paymentNotes,
        };
        salesStore.put(updatedSale);

        // Update corresponding customer's total purchases / records
        if (sale.customerId || sale.customerSerial) {
          const custReq = customerStore.getAll();
          custReq.onsuccess = () => {
            const custs: WholesaleCustomer[] = custReq.result || [];
            const cust = custs.find(
              (c) =>
                (sale.customerId && c.id === sale.customerId) ||
                (sale.customerSerial && c.serialNumber?.toUpperCase() === sale.customerSerial.toUpperCase())
            );
            if (cust) {
              cust.totalPurchasesNpr = (cust.totalPurchasesNpr || 0) + paymentData.amount;
              cust.updatedAt = timestamp;
              customerStore.put(cust);
            }
          };
        }

        // If this sale was for a central order, update the order status & audit trail
        if (sale.orderId) {
          const ordReq = orderStore.get(sale.orderId);
          ordReq.onsuccess = () => {
            const ord: CentralOrder = ordReq.result;
            if (ord) {
              ord.auditTrail = [
                ...(ord.auditTrail || []),
                {
                  timestamp,
                  action: isFullyPaid ? 'Payment Confirmed (Paid in Full)' : 'Partial Payment Recorded',
                  performedBy: paymentData.staffName || 'Admin Desk',
                  details: `Confirmed payment of NPR ${paymentData.amount.toLocaleString()} via ${paymentData.paymentMethod}. Ref: ${paymentData.reference.trim()}.`,
                },
              ];
              if (isFullyPaid && ord.status === 'Billed') {
                ord.status = 'Completed';
              }
              orderStore.put(ord);
            }
          };
        }
      };

      tx.oncomplete = () => {
        notifyDbUpdated('sales');
        resolve({ success: true });
      };

      tx.onerror = () => {
        resolve({ success: false, error: tx.error?.message || 'Failed to record bill payment.' });
      };
    });
  }

  // --------------------------------------------------------------------------
  // CUSTOMER ADVANCE PAYMENTS & UNALLOCATED DEPOSITS (v5)
  // --------------------------------------------------------------------------

  async getAllCustomerAdvances(): Promise<CustomerAdvanceRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('customerAdvances')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('customerAdvances', 'readonly');
      const store = tx.objectStore('customerAdvances');
      const request = store.getAll();
      request.onsuccess = () => {
        const list: CustomerAdvanceRecord[] = request.result || [];
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getCustomerAdvances(customerId: string): Promise<CustomerAdvanceRecord[]> {
    const all = await this.getAllCustomerAdvances();
    return all.filter((a) => a.customerId === customerId);
  }

  async recordCustomerAdvance(advanceData: {
    customerId: string;
    customerSerial: string;
    customerName: string;
    amount: number;
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque' | 'fonepay_qr';
    reference: string;
    notes?: string;
    staffName?: string;
  }): Promise<{ success: boolean; advance?: CustomerAdvanceRecord; error?: string }> {
    if (!advanceData.amount || advanceData.amount <= 0) {
      return { success: false, error: 'Customer advance amount must be greater than zero.' };
    }
    if (!advanceData.reference || !advanceData.reference.trim()) {
      return { success: false, error: 'Payment reference or deposit transaction ID is required.' };
    }

    const db = await this.getDb();
    const timestamp = new Date().toISOString();
    const advanceRecord: CustomerAdvanceRecord = {
      id: `cadv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...advanceData,
      allocatedAmount: 0,
      remainingAmount: advanceData.amount,
      reference: advanceData.reference.trim(),
      notes: advanceData.notes ? advanceData.notes.trim() : undefined,
      staffName: advanceData.staffName || 'Admin Desk',
      status: 'active',
      createdAt: timestamp,
      allocatedInvoices: [],
    };

    return new Promise((resolve) => {
      const tx = db.transaction(['customerAdvances', 'customers'], 'readwrite');
      const advStore = tx.objectStore('customerAdvances');
      const custStore = tx.objectStore('customers');

      advStore.put(advanceRecord);

      const custReq = custStore.get(advanceData.customerId);
      custReq.onsuccess = () => {
        const cust: WholesaleCustomer = custReq.result;
        if (cust) {
          cust.advanceBalanceNpr = (cust.advanceBalanceNpr || 0) + advanceData.amount;
          cust.updatedAt = timestamp;
          custStore.put(cust);
        }
      };

      tx.oncomplete = () => {
        notifyDbUpdated('customerAdvances');
        notifyDbUpdated('customers');
        resolve({ success: true, advance: advanceRecord });
      };
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Failed to record customer advance.' });
    });
  }

  async allocateCustomerAdvance(
    advanceId: string,
    invoiceId: string,
    invoiceNumber: string,
    amountToAllocate: number
  ): Promise<{ success: boolean; error?: string }> {
    if (!amountToAllocate || amountToAllocate <= 0) {
      return { success: false, error: 'Allocation amount must be greater than zero.' };
    }

    const db = await this.getDb();
    const timestamp = new Date().toISOString();

    return new Promise((resolve) => {
      const tx = db.transaction(['customerAdvances', 'sales', 'customers'], 'readwrite');
      const advStore = tx.objectStore('customerAdvances');
      const saleStore = tx.objectStore('sales');
      const custStore = tx.objectStore('customers');

      const advReq = advStore.get(advanceId);
      advReq.onsuccess = () => {
        const adv: CustomerAdvanceRecord = advReq.result;
        if (!adv) {
          tx.abort();
          resolve({ success: false, error: 'Advance record not found.' });
          return;
        }

        if (amountToAllocate > adv.remainingAmount) {
          tx.abort();
          resolve({
            success: false,
            error: `Allocation amount (NPR ${amountToAllocate.toLocaleString()}) exceeds remaining unused advance balance (NPR ${adv.remainingAmount.toLocaleString()}).`,
          });
          return;
        }

        const saleReq = saleStore.get(invoiceId);
        saleReq.onsuccess = () => {
          const sale: CashSale = saleReq.result;
          if (!sale) {
            tx.abort();
            resolve({ success: false, error: 'Invoice not found.' });
            return;
          }

          const currentPaid = sale.amountPaid || 0;
          const balanceDue = Math.max(0, sale.grandTotal - currentPaid);

          if (amountToAllocate > balanceDue) {
            tx.abort();
            resolve({
              success: false,
              error: `Allocation amount exceeds remaining invoice balance due of NPR ${balanceDue.toLocaleString()}.`,
            });
            return;
          }

          // Update advance record
          adv.allocatedAmount += amountToAllocate;
          adv.remainingAmount -= amountToAllocate;
          adv.status = adv.remainingAmount <= 0 ? 'fully_allocated' : 'active';
          adv.allocatedInvoices = [
            ...(adv.allocatedInvoices || []),
            { invoiceNumber, amount: amountToAllocate, allocatedAt: timestamp },
          ];
          advStore.put(adv);

          // Update sale invoice
          const newAmountPaid = currentPaid + amountToAllocate;
          sale.amountPaid = newAmountPaid;
          sale.paymentStatus = newAmountPaid >= sale.grandTotal ? 'paid' : 'partial';
          sale.paymentConfirmedAt = timestamp;
          sale.notes = `${sale.notes ? sale.notes + ' | ' : ''}Allocated NPR ${amountToAllocate.toLocaleString()} from Advance Ref: ${adv.reference}`;
          saleStore.put(sale);

          // Update customer advance balance
          if (adv.customerId) {
            const custReq = custStore.get(adv.customerId);
            custReq.onsuccess = () => {
              const cust: WholesaleCustomer = custReq.result;
              if (cust) {
                cust.advanceBalanceNpr = Math.max(0, (cust.advanceBalanceNpr || 0) - amountToAllocate);
                cust.totalPurchasesNpr = (cust.totalPurchasesNpr || 0) + amountToAllocate;
                cust.updatedAt = timestamp;
                custStore.put(cust);
              }
            };
          }
        };
      };

      tx.oncomplete = () => {
        notifyDbUpdated('customerAdvances');
        notifyDbUpdated('sales');
        notifyDbUpdated('customers');
        resolve({ success: true });
      };
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Failed to allocate advance.' });
    });
  }

  async getAllSerialCounters(): Promise<SerialCounterRecord[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('serialCounters', 'readonly');
      const store = tx.objectStore('serialCounters');
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  async previewNextSerialNumber(category: CustomerCategory): Promise<string> {
    const [counters, customers, users] = await Promise.all([
      this.getAllSerialCounters(),
      this.getAllCustomers(),
      this.getAllSerialUsers(),
    ]);
    return computeNextSerialPreview(category, counters, customers, users);
  }

  async generateNextSerialNumber(category: CustomerCategory): Promise<string> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['serialCounters', 'customers', 'serialUsers'], 'readwrite');
      const counterStore = tx.objectStore('serialCounters');
      const customerStore = tx.objectStore('customers');
      const userStore = tx.objectStore('serialUsers');

      const counterReq = counterStore.get(category);

      counterReq.onsuccess = () => {
        let currentNumber = 0;
        if (counterReq.result && typeof counterReq.result.lastNumber === 'number') {
          currentNumber = counterReq.result.lastNumber;
        }

        const custReq = customerStore.getAll();
        custReq.onsuccess = () => {
          const custs: WholesaleCustomer[] = custReq.result || [];
          const userReq = userStore.getAll();

          userReq.onsuccess = () => {
            const users: SerialUserAccount[] = userReq.result || [];
            let maxExisting = currentNumber;
            const prefix = `${category}-`;

            for (const c of custs) {
              if (c.serialNumber && c.serialNumber.startsWith(prefix)) {
                const numPart = parseInt(c.serialNumber.slice(prefix.length), 10);
                if (!isNaN(numPart) && numPart > maxExisting) {
                  maxExisting = numPart;
                }
              }
            }
            for (const u of users) {
              if (u.userNumber && u.userNumber.startsWith(prefix)) {
                const numPart = parseInt(u.userNumber.slice(prefix.length), 10);
                if (!isNaN(numPart) && numPart > maxExisting) {
                  maxExisting = numPart;
                }
              }
            }

            const nextNum = maxExisting + 1;
            const formattedSerial = formatSerialNumber(category, nextNum);

            const counterRecord: SerialCounterRecord = {
              category,
              lastNumber: nextNum,
              updatedAt: new Date().toISOString(),
            };
            counterStore.put(counterRecord);

            resolve(formattedSerial);
          };
          userReq.onerror = () => reject(userReq.error);
        };
        custReq.onerror = () => reject(custReq.error);
      };
      counterReq.onerror = () => reject(counterReq.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Generates a unique 4-digit customer code (e.g. '0047', '5821')
   * Preserves leading zeros as a 4-character string and guarantees uniqueness in IndexedDB.
   */
  async generateUniqueFourDigitCode(): Promise<string> {
    const allCustomers = await this.getAllCustomers();
    const existingCodes = new Set(
      allCustomers.map((c) => c.fourDigitCode).filter((code): code is string => Boolean(code))
    );

    // Try pseudo-random sampling first
    for (let attempt = 0; attempt < 2000; attempt++) {
      const randomNum = Math.floor(Math.random() * 9999) + 1;
      const candidate = String(randomNum).padStart(4, '0');
      if (!existingCodes.has(candidate)) {
        return candidate;
      }
    }

    // Exhaustive sequential search if heavily saturated
    for (let i = 1; i <= 9999; i++) {
      const candidate = String(i).padStart(4, '0');
      if (!existingCodes.has(candidate)) {
        return candidate;
      }
    }

    throw new Error('All 4-digit customer codes (0001–9999) are allocated.');
  }

  async createCustomerWithSerial(data: {
    name: string;
    category: CustomerCategory;
    shortCode?: string;
    phone?: string;
    notes?: string;
    businessName?: string;
    city?: string;
    address?: string;
    customPassword?: string;
    fourDigitCode?: string;
    status?: 'active' | 'inactive';
    approvalStatus?: 'approved' | 'pending' | 'rejected';
    pricingCategory?: PricingCategoryKey;
    requireActivation?: boolean;
    paymentVerified?: boolean;
    paymentVerifiedBy?: string;
    treeLineHeadId?: string;
    treeLineHeadCode?: string;
    treeLineHeadName?: string;
    treeLineAlphabet?: string;
  }): Promise<{ customer: WholesaleCustomer; serialNumber: string }> {
    if (!data.name || !data.name.trim()) {
      throw new Error('Customer name or short identifying name is required.');
    }
    if (!data.category || !['C', 'B', 'F'].includes(data.category)) {
      throw new Error('Valid category (C, B, or F) is required.');
    }

    const serialNumber = await this.generateNextSerialNumber(data.category);
    const fourDigitCode = data.fourDigitCode || (await this.generateUniqueFourDigitCode());
    const now = new Date().toISOString();
    const customerId = `cust-${Date.now()}-${generateSecureHex(4)}`;

    const salt = generateSecureSalt(`salt_${serialNumber.toLowerCase()}`);
    const hasCustomPassword = Boolean(data.customPassword && data.customPassword.trim().length >= 6);
    const randomEntropy = generateSecureHex(24);
    const passwordToHash = hasCustomPassword ? data.customPassword!.trim() : randomEntropy;
    const activationCode = hasCustomPassword ? undefined : generateSecureActivationCode();
    const passwordHash = await hashPassword(passwordToHash, salt);

    const initialStatus = data.status || (data.approvalStatus === 'pending' ? 'inactive' : 'active');
    const initialApproval = data.approvalStatus || (initialStatus === 'active' ? 'approved' : 'pending');
    const shouldRequireActivation = Boolean(data.requireActivation && !hasCustomPassword);
    const paymentVerifiedAt = data.paymentVerified ? now : undefined;
    const paymentVerifiedBy = data.paymentVerified ? (data.paymentVerifiedBy || 'Admin') : undefined;

    const customer: WholesaleCustomer = {
      id: customerId,
      name: data.name.trim(),
      category: data.category,
      pricingCategory: data.pricingCategory,
      initialPackageCategory: data.category,
      treeLineHeadId: data.treeLineHeadId,
      treeLineHeadCode: data.treeLineHeadCode,
      treeLineHeadName: data.treeLineHeadName,
      treeLineAlphabet: data.treeLineAlphabet,
      paymentVerified: Boolean(data.paymentVerified),
      paymentVerifiedAt,
      paymentVerifiedBy,
      serialNumber,
      fourDigitCode,
      shortCode: data.shortCode ? data.shortCode.trim() : undefined,
      phone: data.phone ? data.phone.trim() : undefined,
      notes: data.notes ? data.notes.trim() : undefined,
      businessName: data.businessName ? data.businessName.trim() : undefined,
      city: data.city ? data.city.trim() : undefined,
      address: data.address ? data.address.trim() : undefined,
      passwordHash,
      salt,
      status: initialStatus,
      approvalStatus: initialApproval,
      registrationDate: now,
      createdAt: now,
      updatedAt: now,
    };

    await this.saveCustomer(customer);

    const serialUser: SerialUserAccount = {
      id: `usr-${Date.now()}-${generateSecureHex(4)}`,
      userNumber: serialNumber,
      customerId: customer.id,
      customerName: customer.name,
      businessName: customer.businessName || customer.name,
      phone: customer.phone || '',
      email: '',
      category: customer.category,
      pricingCategory: data.pricingCategory,
      treeLineHeadId: data.treeLineHeadId,
      treeLineHeadCode: data.treeLineHeadCode,
      treeLineHeadName: data.treeLineHeadName,
      treeLineAlphabet: data.treeLineAlphabet,
      paymentVerified: Boolean(data.paymentVerified),
      paymentVerifiedAt,
      paymentVerifiedBy,
      status: initialApproval === 'pending' || shouldRequireActivation ? 'pending_activation' : 'active',
      passwordHash,
      salt,
      activationCode,
      createdAt: now,
      updatedAt: now,
    };

    await this.saveSerialUser(serialUser);

    return { customer, serialNumber };
  }

  async markCustomerPaymentVerified(
    userNumber: string,
    verified: boolean,
    verifiedBy = 'Admin'
  ): Promise<{ success: boolean; error?: string }> {
    const user = await this.getSerialUserByNumber(userNumber);
    if (!user) return { success: false, error: 'Account not found.' };
    const now = new Date().toISOString();
    const updatedUser: SerialUserAccount = {
      ...user,
      paymentVerified: verified,
      paymentVerifiedAt: verified ? now : undefined,
      paymentVerifiedBy: verified ? verifiedBy : undefined,
      updatedAt: now,
    };
    await this.saveSerialUser(updatedUser);
    if (user.customerId) {
      const cust = await this.getCustomer(user.customerId);
      if (cust) {
        await this.saveCustomer({
          ...cust,
          paymentVerified: verified,
          paymentVerifiedAt: verified ? now : undefined,
          paymentVerifiedBy: verified ? verifiedBy : undefined,
          updatedAt: now,
        });
      }
    }
    return { success: true };
  }

  async completeCustomerPasswordSetup(params: {
    userNumber: string;
    registeredName: string;
    registeredPhone: string;
    activationCode?: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ success: boolean; userNumber?: string; error?: string }> {
    const cleanId = params.userNumber.trim().toUpperCase();
    const enteredName = normalizeVerificationName(params.registeredName);
    const enteredPhone = normalizeVerificationPhone(params.registeredPhone);
    const enteredCode = (params.activationCode || '').trim().toUpperCase();

    if (!cleanId) {
      return { success: false, error: 'Please enter your Admin-issued User ID.' };
    }
    if (!enteredName) {
      return { success: false, error: 'Please enter your registered name.' };
    }
    if (!enteredPhone || enteredPhone.length < 7) {
      return { success: false, error: 'Please enter your registered phone number.' };
    }
    if (params.newPassword.length < 8) {
      return { success: false, error: 'Password must be at least 8 characters long.' };
    }
    if (params.newPassword !== params.confirmPassword) {
      return { success: false, error: 'Passwords do not match. Please re-enter to confirm.' };
    }

    const user = await this.getSerialUserByNumber(cleanId);
    if (!user) {
      return {
        success: false,
        error: 'Unable to verify account details. Please check your User ID, name, and phone number or contact Administration.',
      };
    }

    const linkedCustomer = user.customerId ? await this.getCustomer(user.customerId) : undefined;

    if (user.status === 'revoked' || user.status === 'suspended') {
      return {
        success: false,
        error: 'This account is not eligible for password setup. Please contact the Wholesale Administration Desk.',
      };
    }

    if (linkedCustomer) {
      if (
        linkedCustomer.isArchived ||
        linkedCustomer.approvalStatus === 'pending' ||
        linkedCustomer.approvalStatus === 'rejected' ||
        linkedCustomer.status === 'rejected' ||
        linkedCustomer.status === 'suspended'
      ) {
        return {
          success: false,
          error: 'This account must be approved and active under Administration before setting up a password.',
        };
      }
    }

    // Require persisted Admin payment verification
    const isPaymentVerified = Boolean(user.paymentVerified === true || linkedCustomer?.paymentVerified === true);
    if (!isPaymentVerified) {
      return {
        success: false,
        error: 'Payment verification by Administration is required before setting up a password. Please contact the Wholesale Desk.',
      };
    }

    // Require Admin-issued initial setup status (no self-service password reset for already-active accounts)
    if (user.status !== 'pending_activation' && !user.activationCode && !user.tempResetToken) {
      return {
        success: false,
        error: 'This account already has a password configured. For security, password resets are handled only by Administration.',
      };
    }

    // Verify registered name & registered phone against authoritative record
    const expectedNames = [
      normalizeVerificationName(linkedCustomer?.name),
      normalizeVerificationName(user.customerName),
    ].filter(Boolean);
    const nameMatches = expectedNames.includes(enteredName);

    const expectedPhones = [
      normalizeVerificationPhone(linkedCustomer?.phone),
      normalizeVerificationPhone(user.phone),
    ].filter(Boolean);
    const phoneMatches = expectedPhones.length > 0 && expectedPhones.includes(enteredPhone);

    if (!nameMatches || !phoneMatches) {
      return {
        success: false,
        error: 'Unable to verify account details. Please check your User ID, registered name, and registered phone number.',
      };
    }

    // Strictly enforce activation code or reset token whenever present (no blank bypass)
    const requiredToken = (user.tempResetToken || user.activationCode || '').trim().toUpperCase();
    if (requiredToken && enteredCode !== requiredToken) {
      return {
        success: false,
        error: 'A valid one-time activation code issued by Administration is required.',
      };
    }

    const now = new Date().toISOString();
    const newSalt = generateSecureSalt(`salt_${cleanId.toLowerCase()}`);
    const newHash = await hashPassword(params.newPassword, newSalt);

    const updatedUser: SerialUserAccount = {
      ...user,
      passwordHash: newHash,
      salt: newSalt,
      status: 'active',
      activationCode: undefined,
      tempResetToken: undefined,
      updatedAt: now,
    };
    await this.saveSerialUser(updatedUser);

    if (linkedCustomer) {
      await this.saveCustomer({
        ...linkedCustomer,
        passwordHash: newHash,
        salt: newSalt,
        status: linkedCustomer.status === 'inactive' ? 'active' : linkedCustomer.status,
        approvalStatus: linkedCustomer.approvalStatus || 'approved',
        updatedAt: now,
      });
    }

    return { success: true, userNumber: updatedUser.userNumber };
  }

  async verifyCustomerPassword(userNumber: string, rawPassword: string): Promise<boolean> {
    const user = await this.getSerialUserByNumber(userNumber);
    if (!user || !user.passwordHash || !user.salt) return false;
    const computedHash = await hashPassword(rawPassword, user.salt);
    return computedHash === user.passwordHash;
  }

  private generateClientTempPassword(length = 12): string {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const symbols = '@#$%&*!?';
    const all = upper + lower + digits + symbols;
    const pick = (charset: string): string => {
      const arr = new Uint32Array(1);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(arr);
        return charset[arr[0] % charset.length];
      }
      return charset[Math.floor(Math.random() * charset.length)];
    };
    const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
    while (chars.length < length) {
      chars.push(pick(all));
    }
    for (let i = chars.length - 1; i > 0; i--) {
      const arr = new Uint32Array(1);
      let j: number;
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(arr);
        j = arr[0] % (i + 1);
      } else {
        j = Math.floor(Math.random() * (i + 1));
      }
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }
    return chars.join('');
  }

  async findSerialUserByIdentifier(identifier: string): Promise<SerialUserAccount | undefined> {
    const clean = identifier.trim();
    if (!clean) return undefined;
    const upper = clean.toUpperCase();
    const lower = clean.toLowerCase();
    const all = await this.getAllSerialUsers();
    return all.find(
      (u) =>
        u.userNumber.trim().toUpperCase() === upper ||
        (u.employeeId && u.employeeId.trim().toUpperCase() === upper) ||
        (u.username && u.username.trim().toLowerCase() === lower)
    );
  }

  async listEmployeeSerialAccounts(search?: string): Promise<SerialUserAccount[]> {
    const all = await this.getAllSerialUsers();
    const q = (search || '').trim().toLowerCase();
    return all
      .filter((u) => u.accountRole === 'employee')
      .filter((u) => {
        if (!q) return true;
        return (
          u.customerName.toLowerCase().includes(q) ||
          (u.username || '').toLowerCase().includes(q) ||
          (u.employeeId || '').toLowerCase().includes(q) ||
          u.userNumber.toLowerCase().includes(q) ||
          (u.employeeRole || '').toLowerCase().includes(q) ||
          (u.department || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async createEmployeeSerialAccount(params: {
    fullName: string;
    phone: string;
    employeeRole: string;
    department?: string;
    employeeId?: string;
    username?: string;
    createdBy?: string;
  }): Promise<{
    ok: boolean;
    error?: string;
    account?: SerialUserAccount;
    temporaryPassword?: string;
  }> {
    const cleanName = params.fullName.trim().replace(/\s+/g, ' ');
    const cleanPhone = params.phone.trim();
    const cleanPhoneDigits = cleanPhone.replace(/\D/g, '');
    const cleanRole = params.employeeRole.trim();
    const cleanDept = (params.department || '').trim() || cleanRole;

    if (cleanName.length < 2) return { ok: false, error: 'Please enter the employee full name.' };
    if (cleanPhoneDigits.length < 7) return { ok: false, error: 'Please enter a valid mobile number.' };
    if (cleanRole.length < 2) return { ok: false, error: 'Please enter an employee role or department.' };

    const all = await this.getAllSerialUsers();

    // Prevent duplicate Employee ID
    let resolvedEmpId = (params.employeeId || '').trim().toUpperCase();
    if (resolvedEmpId) {
      const dup = all.some(
        (u) =>
          u.userNumber.trim().toUpperCase() === resolvedEmpId ||
          (u.employeeId && u.employeeId.trim().toUpperCase() === resolvedEmpId)
      );
      if (dup) {
        return { ok: false, error: 'An account with this Employee ID already exists.' };
      }
    } else {
      let seq = all.filter((u) => u.accountRole === 'employee').length + 1;
      resolvedEmpId = `EMP-${String(seq).padStart(4, '0')}`;
      while (
        all.some(
          (u) =>
            u.userNumber.trim().toUpperCase() === resolvedEmpId ||
            (u.employeeId && u.employeeId.trim().toUpperCase() === resolvedEmpId)
        )
      ) {
        seq += 1;
        resolvedEmpId = `EMP-${String(seq).padStart(4, '0')}`;
      }
    }

    // Prevent duplicate Username
    let resolvedUsername = (params.username || '').trim().toLowerCase();
    if (resolvedUsername) {
      const dupUser = all.some((u) => (u.username || '').trim().toLowerCase() === resolvedUsername);
      if (dupUser) {
        return { ok: false, error: 'This username is already taken. Please choose another.' };
      }
    } else {
      const base =
        cleanName
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, '')
          .replace(/\s+/g, '.')
          .slice(0, 28) || 'employee';
      resolvedUsername = base;
      let suffix = 1;
      while (all.some((u) => (u.username || '').trim().toLowerCase() === resolvedUsername)) {
        suffix += 1;
        resolvedUsername = `${base}${suffix}`;
      }
    }

    // Prevent duplicate employee by matching name + mobile number
    const dupPerson = all.some(
      (u) =>
        u.accountRole === 'employee' &&
        u.customerName.trim().replace(/\s+/g, ' ').toLowerCase() === cleanName.toLowerCase() &&
        u.phone.replace(/\D/g, '') === cleanPhoneDigits
    );
    if (dupPerson) {
      return {
        ok: false,
        error: 'An employee account with this name and mobile number already exists.',
      };
    }

    const temporaryPassword = this.generateClientTempPassword(12);
    const salt = generateSecureSalt(`emp_${resolvedEmpId.toLowerCase()}`);
    const passwordHash = await hashPassword(temporaryPassword, salt);
    const now = new Date().toISOString();

    const account: SerialUserAccount = {
      id: `emp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      userNumber: resolvedEmpId,
      customerId: resolvedEmpId,
      customerName: cleanName,
      businessName: cleanDept,
      phone: cleanPhone,
      email: '',
      category: 'C',
      accountRole: 'employee',
      employeeId: resolvedEmpId,
      username: resolvedUsername,
      department: cleanDept,
      employeeRole: cleanRole,
      mustChangePassword: true,
      createdBy: params.createdBy || 'Admin',
      paymentVerified: true,
      status: 'active_pending_password_change',
      passwordHash,
      salt,
      createdAt: now,
      updatedAt: now,
    };

    await this.saveSerialUser(account);
    return { ok: true, account, temporaryPassword };
  }

  async setEmployeeSerialStatus(
    id: string,
    active: boolean
  ): Promise<{ ok: boolean; error?: string; account?: SerialUserAccount }> {
    const all = await this.getAllSerialUsers();
    const user = all.find((u) => u.id === id && u.accountRole === 'employee');
    if (!user) return { ok: false, error: 'Employee account not found.' };
    const updated: SerialUserAccount = {
      ...user,
      status: active
        ? user.mustChangePassword
          ? 'active_pending_password_change'
          : 'active'
        : 'inactive',
      updatedAt: new Date().toISOString(),
    };
    await this.saveSerialUser(updated);
    return { ok: true, account: updated };
  }

  async resetEmployeeSerialPassword(
    id: string
  ): Promise<{ ok: boolean; error?: string; account?: SerialUserAccount; temporaryPassword?: string }> {
    const all = await this.getAllSerialUsers();
    const user = all.find((u) => u.id === id && u.accountRole === 'employee');
    if (!user) return { ok: false, error: 'Employee account not found.' };
    const temporaryPassword = this.generateClientTempPassword(12);
    const salt = generateSecureSalt(`emp_reset_${Date.now()}`);
    const passwordHash = await hashPassword(temporaryPassword, salt);
    const updated: SerialUserAccount = {
      ...user,
      passwordHash,
      salt,
      mustChangePassword: true,
      status: 'active_pending_password_change',
      updatedAt: new Date().toISOString(),
    };
    await this.saveSerialUser(updated);
    return { ok: true, account: updated, temporaryPassword };
  }

  async forceEmployeeSerialPasswordChange(
    id: string
  ): Promise<{ ok: boolean; error?: string; account?: SerialUserAccount }> {
    const all = await this.getAllSerialUsers();
    const user = all.find((u) => u.id === id && u.accountRole === 'employee');
    if (!user) return { ok: false, error: 'Employee account not found.' };
    const updated: SerialUserAccount = {
      ...user,
      mustChangePassword: true,
      status: user.status === 'inactive' ? 'inactive' : 'active_pending_password_change',
      updatedAt: new Date().toISOString(),
    };
    await this.saveSerialUser(updated);
    return { ok: true, account: updated };
  }

  async changeSerialUserPassword(params: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ ok: boolean; error?: string; message?: string; account?: SerialUserAccount }> {
    if (params.newPassword.length < 8) {
      return { ok: false, error: 'New password must be at least 8 characters long.' };
    }
    if (params.newPassword !== params.confirmPassword) {
      return { ok: false, error: 'New password and confirm password do not match.' };
    }
    if (params.currentPassword === params.newPassword) {
      return { ok: false, error: 'Please choose a new password different from your temporary password.' };
    }
    const all = await this.getAllSerialUsers();
    const user = all.find((u) => u.id === params.userId || u.userNumber === params.userId);
    if (!user) return { ok: false, error: 'Account not found.' };
    if (user.status === 'inactive' || user.status === 'suspended' || user.status === 'revoked') {
      return { ok: false, error: 'This account is deactivated. Please contact Administration.' };
    }
    const currentHash = await hashPassword(params.currentPassword, user.salt);
    if (currentHash !== user.passwordHash) {
      return { ok: false, error: 'Current temporary password is incorrect.' };
    }
    const newSalt = generateSecureSalt(`pwd_${user.userNumber.toLowerCase()}`);
    const newHash = await hashPassword(params.newPassword, newSalt);
    const updated: SerialUserAccount = {
      ...user,
      passwordHash: newHash,
      salt: newSalt,
      mustChangePassword: false,
      status: 'active',
      activationCode: undefined,
      tempResetToken: undefined,
      updatedAt: new Date().toISOString(),
    };
    await this.saveSerialUser(updated);
    if (user.customerId) {
      const cust = await this.getCustomer(user.customerId);
      if (cust) {
        await this.saveCustomer({
          ...cust,
          passwordHash: newHash,
          salt: newSalt,
          updatedAt: updated.updatedAt,
        });
      }
    }
    return {
      ok: true,
      message: 'Your password has been updated successfully. Welcome to Eleva Textile!',
      account: updated,
    };
  }

  async setCustomerAccessStatus(
    customerId: string,
    status: AccountStatus,
    approvalStatus?: 'approved' | 'pending' | 'rejected'
  ): Promise<void> {
    const cust = await this.getCustomer(customerId);
    if (!cust) throw new Error('Customer record not found');

    cust.status = status;
    if (approvalStatus) {
      cust.approvalStatus = approvalStatus;
    } else if (status === 'active' || status === 'reactivation_approved') {
      cust.approvalStatus = 'approved';
    } else if (status === 'rejected') {
      cust.approvalStatus = 'rejected';
    }
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status =
          status === 'active' || status === 'reactivation_approved'
            ? 'active'
            : status === 'suspended' || status === 'deactivated'
            ? 'suspended'
            : status === 'rejected'
            ? 'revoked'
            : 'pending_activation';
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
  }

  async deactivateCustomer(customerId: string, reason?: string): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };
    cust.status = 'deactivated';
    cust.deactivatedAt = new Date().toISOString();
    cust.deactivationReason = reason || 'Deactivated by administration';
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);
    if (cust.serialNumber) {
      const su = await this.getSerialUserByNumber(cust.serialNumber);
      if (su) {
        su.status = 'suspended';
        su.updatedAt = new Date().toISOString();
        await this.saveSerialUser(su);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async requestCustomerReactivation(customerId: string, reason: string): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Member record not found' };
    if (cust.status === 'active') {
      return { success: false, error: 'Member account is already active.' };
    }
    cust.status = 'reactivation_pending';
    cust.reactivationRequestedAt = new Date().toISOString();
    cust.reactivationRequestReason = reason.trim() || 'Member requested reactivation';
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);
    notifyDbUpdated('customers');
    return { success: true };
  }

  async approveCustomerReactivation(customerId: string, actor = 'Admin'): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Member record not found' };
    const now = new Date().toISOString();
    cust.status = 'active';
    cust.approvalStatus = 'approved';
    delete cust.rejectionReason;
    delete cust.deactivationReason;
    cust.notes = cust.notes
      ? `${cust.notes}\n[${now.slice(0, 10)}] Reactivation approved by ${actor}`
      : `[${now.slice(0, 10)}] Reactivation approved by ${actor}`;
    cust.updatedAt = now;
    await this.saveCustomer(cust);
    if (cust.serialNumber) {
      const su = await this.getSerialUserByNumber(cust.serialNumber);
      if (su) {
        su.status = 'active';
        su.updatedAt = now;
        await this.saveSerialUser(su);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async approveCustomer(
    customerId: string,
    category?: CustomerCategory
  ): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };

    cust.status = 'active';
    cust.approvalStatus = 'approved';
    delete cust.rejectionReason;
    if (category) cust.category = category;
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status = 'active';
        if (category) serialUser.category = category;
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async rejectCustomer(
    customerId: string,
    reason?: string
  ): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };

    cust.status = 'inactive';
    cust.approvalStatus = 'rejected';
    cust.rejectionReason = reason || 'Wholesale application did not meet trading criteria.';
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status = 'revoked';
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async suspendCustomer(customerId: string): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };

    cust.status = 'suspended';
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status = 'suspended';
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async reactivateCustomer(customerId: string): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };

    cust.status = 'active';
    cust.approvalStatus = 'approved';
    delete cust.rejectionReason;
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status = 'active';
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async archiveCustomer(customerId: string): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };

    cust.isArchived = true;
    cust.status = 'inactive';
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status = 'suspended';
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async unarchiveCustomer(customerId: string): Promise<{ success: boolean; error?: string }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { success: false, error: 'Customer record not found' };

    cust.isArchived = false;
    cust.status = 'active';
    cust.approvalStatus = 'approved';
    delete cust.rejectionReason;
    cust.updatedAt = new Date().toISOString();
    await this.saveCustomer(cust);

    if (cust.serialNumber) {
      const serialUser = await this.getSerialUserByNumber(cust.serialNumber);
      if (serialUser) {
        serialUser.status = 'active';
        serialUser.updatedAt = new Date().toISOString();
        await this.saveSerialUser(serialUser);
      }
    }
    notifyDbUpdated('customers');
    return { success: true };
  }

  async getCustomerBillingHistory(
    customerId: string,
    customerName?: string,
    customerSerial?: string
  ): Promise<CashSale[]> {
    const allSales = await this.getAllSales();
    const normName = customerName ? customerName.trim().toLowerCase() : '';
    const normSerial = customerSerial ? customerSerial.trim().toUpperCase() : '';

    return allSales.filter((s) => {
      if (s.customerId && s.customerId === customerId) return true;
      if (s.customerSerial && normSerial && s.customerSerial.toUpperCase() === normSerial) return true;
      if (s.customerName && normName && s.customerName.trim().toLowerCase() === normName) return true;
      return false;
    });
  }

  async getCustomerOrders(customerIdOrUserNumber: string): Promise<CentralOrder[]> {
    const allOrders = await this.getAllCentralOrders();
    const query = customerIdOrUserNumber.trim().toUpperCase();
    return allOrders.filter(
      (o) => o.customerId === customerIdOrUserNumber || o.userNumber.toUpperCase() === query
    );
  }

  async updateCbfAmounts(amounts: { C?: number | null; B?: number | null; F?: number | null }): Promise<AppSettings> {
    const current = await this.getSettings();
    const validated: { C?: number | null; B?: number | null; F?: number | null } = {
      C: current.cbfAmounts?.C !== undefined ? current.cbfAmounts.C : 101000,
      B: current.cbfAmounts?.B !== undefined ? current.cbfAmounts.B : 35000,
      F: current.cbfAmounts?.F !== undefined ? current.cbfAmounts.F : 7000,
    };

    for (const cat of ['C', 'B', 'F'] as const) {
      if (amounts[cat] !== undefined) {
        const val = amounts[cat];
        if (val === null || val === undefined) {
          validated[cat] = null;
        } else {
          const num = Number(val);
          if (isNaN(num) || num < 0) {
            throw new Error(`Invalid amount for Category ${cat}. Must be a non-negative number.`);
          }
          validated[cat] = num;
        }
      }
    }

    const updated: AppSettings = {
      ...current,
      cbfAmounts: validated,
    };
    await this.saveSettings(updated);
    return updated;
  }

  async getCbfAmounts(): Promise<{ C: number | null; B: number | null; F: number | null }> {
    const settings = await this.getSettings();
    return {
      C: settings.cbfAmounts?.C !== undefined ? settings.cbfAmounts.C : 101000,
      B: settings.cbfAmounts?.B !== undefined ? settings.cbfAmounts.B : 35000,
      F: settings.cbfAmounts?.F !== undefined ? settings.cbfAmounts.F : 7000,
    };
  }

  // --------------------------------------------------------------------------
  // SUPPLIERS (v2)
  // --------------------------------------------------------------------------

  async getAllSuppliers(): Promise<WholesaleSupplier[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('suppliers', 'readonly');
      const store = tx.objectStore('suppliers');
      const request = store.getAll();
      request.onsuccess = () => {
        const list: WholesaleSupplier[] = request.result || [];
        list.sort((a, b) => a.name.localeCompare(b.name));
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveSupplier(supplier: WholesaleSupplier): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('suppliers', 'readwrite');
      const store = tx.objectStore('suppliers');
      const request = store.put(supplier);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async deleteSupplier(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('suppliers', 'readwrite');
      const store = tx.objectStore('suppliers');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  // --------------------------------------------------------------------------
  // SUPPLIER PAYMENTS & ACCOUNTS PAYABLE (v5)
  // --------------------------------------------------------------------------

  async getAllSupplierPayments(): Promise<SupplierPaymentRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('supplierPayments')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('supplierPayments', 'readonly');
      const store = tx.objectStore('supplierPayments');
      const request = store.getAll();
      request.onsuccess = () => {
        const list: SupplierPaymentRecord[] = request.result || [];
        list.sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getSupplierPaymentsBySupplier(supplierId: string): Promise<SupplierPaymentRecord[]> {
    const all = await this.getAllSupplierPayments();
    return all.filter((p) => p.supplierId === supplierId);
  }

  async recordSupplierPayment(paymentData: {
    supplierId: string;
    supplierName: string;
    purchaseId?: string;
    purchaseNumber?: string;
    amount: number;
    paymentDate: string;
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque' | 'fonepay_qr';
    reference: string;
    notes?: string;
    staffName?: string;
  }): Promise<{ success: boolean; payment?: SupplierPaymentRecord; error?: string }> {
    if (!paymentData.amount || paymentData.amount <= 0) {
      return { success: false, error: 'Supplier payment amount must be greater than zero.' };
    }
    if (!paymentData.reference || !paymentData.reference.trim()) {
      return { success: false, error: 'Payment reference or transaction ID is required.' };
    }

    const db = await this.getDb();
    const timestamp = new Date().toISOString();
    const paymentRecord: SupplierPaymentRecord = {
      id: `spay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...paymentData,
      reference: paymentData.reference.trim(),
      notes: paymentData.notes ? paymentData.notes.trim() : undefined,
      staffName: paymentData.staffName || 'Admin Desk',
      createdAt: timestamp,
    };

    return new Promise((resolve) => {
      const tx = db.transaction(['supplierPayments', 'suppliers'], 'readwrite');
      const payStore = tx.objectStore('supplierPayments');
      const suppStore = tx.objectStore('suppliers');

      payStore.put(paymentRecord);

      const suppReq = suppStore.get(paymentData.supplierId);
      suppReq.onsuccess = () => {
        const supp: WholesaleSupplier = suppReq.result;
        if (supp) {
          supp.totalPaidNpr = (supp.totalPaidNpr || 0) + paymentData.amount;
          suppStore.put(supp);
        }
      };

      tx.oncomplete = () => {
        notifyDbUpdated('supplierPayments');
        notifyDbUpdated('suppliers');
        resolve({ success: true, payment: paymentRecord });
      };
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Failed to record supplier payment.' });
    });
  }

  // --------------------------------------------------------------------------
  // EXPENSES (v2)
  // --------------------------------------------------------------------------

  async getAllExpenses(): Promise<WholesaleExpense[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('expenses', 'readonly');
      const store = tx.objectStore('expenses');
      const request = store.getAll();
      request.onsuccess = () => {
        const list: WholesaleExpense[] = request.result || [];
        list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveExpense(expense: WholesaleExpense): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('expenses', 'readwrite');
      const store = tx.objectStore('expenses');
      const request = store.put(expense);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async deleteExpense(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('expenses', 'readwrite');
      const store = tx.objectStore('expenses');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  // --------------------------------------------------------------------------
  // CATEGORIES (v2)
  // --------------------------------------------------------------------------

  async getAllCategories(): Promise<WholesaleCategory[]> {
    const tx = await this.openTransaction('categories', 'readonly');
    return new Promise((resolve, reject) => {
      const store = tx.objectStore('categories');
      const request = store.getAll();
      request.onsuccess = () => {
        const list: WholesaleCategory[] = request.result || [];
        list.sort((a, b) => a.name.localeCompare(b.name));
        resolve(list);
      };
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB categories transaction aborted.'));
    });
  }

  async saveCategory(category: WholesaleCategory): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('categories', 'readwrite');
      const store = tx.objectStore('categories');
      const request = store.put(category);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async deleteCategory(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('categories', 'readwrite');
      const store = tx.objectStore('categories');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  // --------------------------------------------------------------------------
  // SERIAL USERS (v3) - Unique User Number / Serial Code Customer Logins
  // --------------------------------------------------------------------------

  async getAllSerialUsers(): Promise<SerialUserAccount[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('serialUsers', 'readonly');
      const store = tx.objectStore('serialUsers');
      const request = store.getAll();
      request.onsuccess = () => {
        const users: SerialUserAccount[] = request.result || [];
        users.sort((a, b) => a.userNumber.localeCompare(b.userNumber));
        resolve(users);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async getSerialUserByNumber(userNumber: string): Promise<SerialUserAccount | undefined> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('serialUsers', 'readonly');
      const store = tx.objectStore('serialUsers');
      const index = store.index('by_userNumber');
      const request = index.get(userNumber.trim().toUpperCase());
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async saveSerialUser(user: SerialUserAccount): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('serialUsers', 'readwrite');
      const store = tx.objectStore('serialUsers');
      const request = store.put({
        ...user,
        userNumber: user.userNumber.trim().toUpperCase(),
        updatedAt: new Date().toISOString(),
      });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async deleteSerialUser(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('serialUsers', 'readwrite');
      const store = tx.objectStore('serialUsers');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  // --------------------------------------------------------------------------
  // CENTRAL ORDERS & ATOMIC BILLING INVENTORY DEDUCTION (v3)
  // --------------------------------------------------------------------------

  async getAllCentralOrders(): Promise<CentralOrder[]> {
    const tx = await this.openTransaction('centralOrders', 'readonly');
    return new Promise((resolve, reject) => {
      const store = tx.objectStore('centralOrders');
      const request = store.getAll();
      request.onsuccess = () => {
        const orders: CentralOrder[] = request.result || [];
        // Sort newest first
        orders.sort((a, b) => new Date(b.submissionDate).getTime() - new Date(a.submissionDate).getTime());
        resolve(orders);
      };
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB centralOrders transaction aborted.'));
    });
  }

  async getCentralOrdersByUser(userNumber: string): Promise<CentralOrder[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('centralOrders', 'readonly');
      const store = tx.objectStore('centralOrders');
      const index = store.index('by_userNumber');
      const request = index.getAll(userNumber.trim().toUpperCase());
      request.onsuccess = () => {
        const orders: CentralOrder[] = request.result || [];
        orders.sort((a, b) => new Date(b.submissionDate).getTime() - new Date(a.submissionDate).getTime());
        resolve(orders);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveCentralOrder(order: CentralOrder): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('centralOrders', 'readwrite');
      const store = tx.objectStore('centralOrders');
      const request = store.put(order);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async getCentralOrder(id: string): Promise<CentralOrder | undefined> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('centralOrders', 'readonly');
      const store = tx.objectStore('centralOrders');
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getGuestOrderWithVerification(orderNumber: string, phone: string): Promise<CentralOrder | null> {
    const all = await this.getAllCentralOrders();
    const cleanNum = orderNumber.trim().toUpperCase();
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    if (!cleanNum || cleanPhone.length < 7) return null;
    const matched = all.find((o) => {
      const numMatches = o.orderNumber.toUpperCase() === cleanNum;
      const orderPhone = (o.contactPhone || '').replace(/[^0-9]/g, '');
      const phoneMatches = orderPhone.length >= 7 && (orderPhone.endsWith(cleanPhone) || cleanPhone.endsWith(orderPhone));
      return numMatches && phoneMatches;
    });
    return matched || null;
  }

  async deleteCentralOrder(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('centralOrders', 'readwrite');
      const store = tx.objectStore('centralOrders');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * ATOMIC INVENTORY DEDUCTION DURING BILLING
   * Critical requirement: Immediately validates variant-level stock across all items,
   * decrements central inventory atomically, creates StockMovement audit log, and generates official invoice.
   */
  async atomicBillCentralOrder(
    orderId: string,
    billingDetails: { staffName: string; counterId: string; gstPercent?: number }
  ): Promise<{ success: boolean; invoiceNumber?: string; order?: CentralOrder; error?: string }> {
    const db = await this.getDb();
    const timestamp = new Date().toISOString();

    let generatedInvoiceNumber = '';
    let updatedOrderRef: CentralOrder | undefined;

    return new Promise((resolve) => {
      const tx = db.transaction(
        ['products', 'centralOrders', 'stockMovements', 'sales'],
        'readwrite'
      );
      const orderStore = tx.objectStore('centralOrders');
      const productStore = tx.objectStore('products');
      const movementStore = tx.objectStore('stockMovements');
      const salesStore = tx.objectStore('sales');

      const orderReq = orderStore.get(orderId);

      orderReq.onsuccess = () => {
        const order: CentralOrder = orderReq.result;
        if (!order) {
          tx.abort();
          resolve({ success: false, error: 'Order not found in central database.' });
          return;
        }

        if (order.dispatchDeducted) {
          tx.abort();
          resolve({
            success: false,
            error: `Order #${order.orderNumber} inventory was already deducted atomically during Main Admin Dispatch. Duplicate POS deduction blocked.`,
          });
          return;
        }

        if (order.status !== 'Approved') {
          tx.abort();
          resolve({
            success: false,
            error: `Order #${order.orderNumber} cannot be billed. Only orders with "Approved" status can be converted to an invoice. Current status: "${order.status}".`,
          });
          return;
        }

        // Fetch each product from catalog
        const productPromises: Promise<ClothingProduct>[] = order.items.map(
          (item) =>
            new Promise((res, rej) => {
              const req = productStore.get(item.productId);
              req.onsuccess = () => res(req.result);
              req.onerror = () => rej(req.error);
            })
        );

        Promise.all(productPromises)
          .then((fetchedProducts) => {
            const invoiceNumber = `INV-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
            generatedInvoiceNumber = invoiceNumber;
            const updatedProductsMap = new Map<string, ClothingProduct>();
            let subtotal = 0;

            for (let i = 0; i < order.items.length; i++) {
              const item = order.items[i];
              const product = fetchedProducts[i];
              const currentProd = updatedProductsMap.get(item.productId) || product;

              if (!currentProd) {
                tx.abort();
                resolve({
                  success: false,
                  error: `Product "${item.productName}" was not found in catalog.`,
                });
                return;
              }

              // Locate variant by ID or (size + color)
              let vIdx = -1;
              if (item.variantId) {
                vIdx = currentProd.variants.findIndex((v) => v.id === item.variantId);
              }
              if (vIdx === -1) {
                vIdx = currentProd.variants.findIndex(
                  (v) =>
                    v.size.toLowerCase() === item.size.toLowerCase() &&
                    v.color.toLowerCase() === item.color.toLowerCase()
                );
              }
              if (vIdx === -1 && currentProd.variants.length > 0) {
                vIdx = 0;
              }

              if (vIdx === -1) {
                tx.abort();
                resolve({
                  success: false,
                  error: `Variant Size: ${item.size}, Color: ${item.color} not found for "${currentProd.name}".`,
                });
                return;
              }

              const variant = currentProd.variants[vIdx];
              const billQty = item.approvedQuantity || item.requestedQuantity;
              const stockBefore = variant.stock;

              if (variant.stock < billQty) {
                tx.abort();
                resolve({
                  success: false,
                  error: `Insufficient stock for "${currentProd.name}" (${variant.size} / ${variant.color}). Available: ${variant.stock}, Required: ${billQty}.`,
                });
                return;
              }

              const stockAfter = stockBefore - billQty;
              const updatedVariant = { ...variant, stock: stockAfter };
              const updatedVariants = [...currentProd.variants];
              updatedVariants[vIdx] = updatedVariant;

              const updatedProduct: ClothingProduct = {
                ...currentProd,
                variants: updatedVariants,
                totalStock: updatedVariants.reduce((s, v) => s + v.stock, 0),
                updatedAt: timestamp,
              };
              updatedProductsMap.set(currentProd.id, updatedProduct);

              // Stock movement record
              const movement: StockMovement = {
                id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                productId: currentProd.id,
                variantId: variant.id,
                productName: currentProd.name,
                sku: variant.sku,
                size: variant.size,
                color: variant.color,
                type: 'order_billing',
                quantityDelta: -billQty,
                stockBefore,
                stockAfter,
                referenceId: invoiceNumber,
                reason: `Central Order #${order.orderNumber} (User: ${order.userNumber})`,
                timestamp,
                billingCounterId: billingDetails.counterId,
                performedBy: billingDetails.staffName,
              };
              movementStore.put(movement);

              item.billedQuantity = billQty;
              item.lineTotal = billQty * (item.unitPrice || currentProd.sellingPrice);
              subtotal += item.lineTotal;
            }

            // Save updated products
            for (const prod of updatedProductsMap.values()) {
              productStore.put(prod);
            }

            const gstRate = billingDetails.gstPercent !== undefined ? billingDetails.gstPercent : (order.gstPercent || 13);
            const gstAmount = Math.round((subtotal * gstRate) / 100);
            const grandTotal = subtotal + gstAmount;

            const updatedOrder: CentralOrder = {
              ...order,
              status: 'Billed',
              dispatchDeducted: true,
              dispatchDeductedAt: timestamp,
              digitalBillIssuedAt: timestamp,
              subtotal,
              gstPercent: gstRate,
              gstAmount,
              grandTotal,
              invoiceNumber: generatedInvoiceNumber,
              billedDate: timestamp,
              billedByStaff: billingDetails.staffName,
              billingCounterId: billingDetails.counterId,
              auditTrail: [
                ...(order.auditTrail || []),
                {
                  timestamp,
                  action: 'Finalized Billing & Deducted Inventory',
                  performedBy: billingDetails.staffName,
                  counterId: billingDetails.counterId,
                  details: `Issued Invoice #${generatedInvoiceNumber}. Atomically deducted stock across ${order.items.length} variants. Grand Total: NPR ${grandTotal}.`,
                },
              ],
            };
            updatedOrderRef = updatedOrder;
            orderStore.put(updatedOrder);

            // Record consolidated CashSale
            const saleRecord: CashSale = {
              id: `sale-order-${order.id}`,
              invoiceNumber: generatedInvoiceNumber,
              timestamp,
              orderId: order.id,
              orderNumber: order.orderNumber,
              customerSerial: order.userNumber,
              customerCategory: order.customerCategory,
              staffName: billingDetails.staffName,
              billingCounterId: billingDetails.counterId,
              items: order.items.map((it) => {
                const matchedProd = updatedProductsMap.get(it.productId);
                return {
                  productId: it.productId,
                  variantId: it.variantId || '',
                  productName: it.productName,
                  sku: it.sku,
                  size: it.size,
                  color: it.color,
                  design: it.designStyleCode,
                  unit: it.unit as any,
                  unitPrice: it.unitPrice,
                  quantity: it.billedQuantity,
                  discount: 0,
                  lineTotal: it.lineTotal,
                  purchaseCostAtSale: 0,
                  imageUrl: matchedProd?.imageUrl,
                };
              }),
              subtotal,
              discountTotal: 0,
              taxRatePercent: gstRate,
              taxAmount: gstAmount,
              grandTotal,
              cashReceived: grandTotal,
              changeReturned: 0,
              paymentMethod: 'cash',
              customerName: `${order.businessName} (${order.userNumber})`,
              customerPhone: order.contactPhone,
              notes: `Order #${order.orderNumber} Billed via ${billingDetails.counterId}`,
              status: 'completed',
            };
            salesStore.put(saleRecord);
          })
          .catch((err) => {
            tx.abort();
            resolve({ success: false, error: err?.message || 'Database error during order billing' });
          });
      };

      tx.oncomplete = () => {
        notifyDbUpdated('centralOrders');
        notifyDbUpdated('products');
        notifyDbUpdated('sales');
        resolve({ success: true, invoiceNumber: generatedInvoiceNumber, order: updatedOrderRef });
      };

      tx.onerror = () => {
        resolve({ success: false, error: tx.error?.message || 'Transaction failed.' });
      };
    });
  }

  /**
   * ATOMIC ORDER / INVOICE CANCELLATION & CONTROLLED STOCK REVERSAL
   */
  async atomicReverseCentralOrder(
    orderId: string,
    reason: string,
    staffName: string,
    counterId: string = 'COUNTER-01'
  ): Promise<{ success: boolean; error?: string }> {
    const db = await this.getDb();
    const timestamp = new Date().toISOString();

    return new Promise((resolve) => {
      const tx = db.transaction(['products', 'centralOrders', 'stockMovements', 'sales'], 'readwrite');
      const orderStore = tx.objectStore('centralOrders');
      const productStore = tx.objectStore('products');
      const movementStore = tx.objectStore('stockMovements');
      const salesStore = tx.objectStore('sales');

      const orderReq = orderStore.get(orderId);

      orderReq.onsuccess = () => {
        const order: CentralOrder = orderReq.result;
        if (!order) {
          tx.abort();
          resolve({ success: false, error: 'Order not found.' });
          return;
        }

        if (order.status === 'Cancelled') {
          tx.abort();
          resolve({ success: false, error: 'Order is already cancelled.' });
          return;
        }

        const shouldRestoreStock =
          Boolean(order.dispatchDeducted) ||
          order.status === 'Billed' ||
          order.status === 'Ready for Dispatch' ||
          order.status === 'Dispatched';

        const applyOrderCancelPut = () => {
          const updatedOrder: CentralOrder = {
            ...order,
            status: 'Cancelled',
            rejectionReason: reason,
            auditTrail: [
              ...(order.auditTrail || []),
              {
                timestamp,
                action: 'Order & Invoice Cancelled',
                performedBy: staffName,
                counterId,
                details: `Cancelled order #${order.orderNumber}. Reason: ${reason}. ${shouldRestoreStock ? 'Restored deducted stock quantities.' : 'No stock had been deducted.'}`,
              },
            ],
          };
          orderStore.put(updatedOrder);

          if (order.invoiceNumber) {
            const saleReq = salesStore.index('by_invoice').get(order.invoiceNumber);
            saleReq.onsuccess = () => {
              const sale = saleReq.result;
              if (sale) {
                sale.status = 'cancelled';
                sale.notes = `${sale.notes || ''} [Cancelled: ${reason}]`;
                salesStore.put(sale);
              }
            };
          }
        };

        if (!shouldRestoreStock) {
          applyOrderCancelPut();
          return;
        }

        // Fetch all distinct products cleanly before mutating so multi-variant items never overwrite each other
        const productPromises: Promise<ClothingProduct | undefined>[] = order.items.map(
          (item) =>
            new Promise((res, rej) => {
              const req = productStore.get(item.productId);
              req.onsuccess = () => res(req.result);
              req.onerror = () => rej(req.error);
            })
        );

        Promise.all(productPromises)
          .then((fetchedProducts) => {
            const updatedProductsMap = new Map<string, ClothingProduct>();
            for (let i = 0; i < order.items.length; i++) {
              const item = order.items[i];
              const billQty = item.billedQuantity || item.approvedQuantity || item.requestedQuantity;
              if (billQty <= 0) continue;

              const currentProd = updatedProductsMap.get(item.productId) || fetchedProducts[i];
              if (!currentProd) continue;

              let vIdx = -1;
              if (item.variantId) {
                vIdx = currentProd.variants.findIndex((v) => v.id === item.variantId);
              }
              if (vIdx === -1) {
                vIdx = currentProd.variants.findIndex(
                  (v) =>
                    v.size.toLowerCase() === item.size.toLowerCase() &&
                    v.color.toLowerCase() === item.color.toLowerCase()
                );
              }
              if (vIdx === -1 && currentProd.variants.length > 0) {
                vIdx = 0;
              }
              if (vIdx === -1) continue;

              const variant = currentProd.variants[vIdx];
              const stockBefore = variant.stock;
              const stockAfter = stockBefore + billQty;
              const updatedVariants = [...currentProd.variants];
              updatedVariants[vIdx] = { ...variant, stock: stockAfter };

              updatedProductsMap.set(currentProd.id, {
                ...currentProd,
                variants: updatedVariants,
                totalStock: updatedVariants.reduce((s, v) => s + v.stock, 0),
                updatedAt: timestamp,
              });

              const movement: StockMovement = {
                id: `mov-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
                productId: currentProd.id,
                variantId: variant.id,
                productName: currentProd.name,
                sku: variant.sku,
                size: variant.size,
                color: variant.color,
                type: 'order_reversal',
                quantityDelta: +billQty,
                stockBefore,
                stockAfter,
                referenceId: order.invoiceNumber || order.orderNumber,
                reason: `Order Reversal: ${reason}`,
                timestamp,
                billingCounterId: counterId,
                performedBy: staffName,
              };
              movementStore.put(movement);
            }

            for (const prod of updatedProductsMap.values()) {
              productStore.put(prod);
            }
            applyOrderCancelPut();
          })
          .catch(() => {
            tx.abort();
            resolve({ success: false, error: 'Failed reading catalog products during reversal.' });
          });
      };

      tx.oncomplete = () => resolve({ success: true });
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Reversal failed.' });
    });
  }

  // --------------------------------------------------------------------------
  // STOREFRONT WISHLIST (v3) - Private per User Number
  // --------------------------------------------------------------------------

  async getWishlist(userNumber: string): Promise<StorefrontWishlistItem[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('wishlists', 'readonly');
      const store = tx.objectStore('wishlists');
      const index = store.index('by_userNumber');
      const request = index.getAll(userNumber.trim().toUpperCase());
      request.onsuccess = () => {
        const list: StorefrontWishlistItem[] = request.result || [];
        list.sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime());
        resolve(list);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async addToWishlist(item: Omit<StorefrontWishlistItem, 'id' | 'addedAt'>): Promise<StorefrontWishlistItem> {
    const db = await this.getDb();
    const wishlistItem: StorefrontWishlistItem = {
      ...item,
      id: `wish-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userNumber: item.userNumber.trim().toUpperCase(),
      addedAt: new Date().toISOString(),
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction('wishlists', 'readwrite');
      const store = tx.objectStore('wishlists');
      const request = store.put(wishlistItem);
      request.onsuccess = () => resolve(wishlistItem);
      request.onerror = () => reject(request.error);
    });
  }

  async removeFromWishlist(id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('wishlists', 'readwrite');
      const store = tx.objectStore('wishlists');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async clearWishlist(userNumber: string): Promise<void> {
    const items = await this.getWishlist(userNumber);
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('wishlists', 'readwrite');
      const store = tx.objectStore('wishlists');
      for (const it of items) {
        store.delete(it.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getAllWishlists(): Promise<StorefrontWishlistItem[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('wishlists', 'readonly');
      const store = tx.objectStore('wishlists');
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  // --------------------------------------------------------------------------
  // DESIGNATED POS COUNTER & WORKSTATIONS
  // --------------------------------------------------------------------------

  async getAllBillingCounters(): Promise<BillingCounter[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('billingCounters', 'readonly');
      const store = tx.objectStore('billingCounters');
      const request = store.getAll();
      request.onsuccess = () => {
        const counters: BillingCounter[] = request.result || [];
        counters.sort((a, b) => a.code.localeCompare(b.code));
        resolve(counters);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async saveBillingCounter(counter: BillingCounter): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('billingCounters', 'readwrite');
      const store = tx.objectStore('billingCounters');
      const request = store.put(counter);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async getDesignatedBillingCounter(): Promise<BillingCounter> {
    const all = await this.getAllBillingCounters();
    const designated = all.find((c) => c.code === 'POS-MAIN-01') || all[0];
    if (designated) return designated;
    const defaultCounter: BillingCounter = {
      id: 'cnt-pos-main-01',
      code: 'POS-MAIN-01',
      name: 'Designated Wholesale POS Billing Counter',
      location: 'Main Showroom Billing Desk',
      isOnline: true,
      lastActive: new Date().toISOString(),
    };
    await this.saveBillingCounter(defaultCounter);
    return defaultCounter;
  }

  async consolidateDesignatedPosCounter(): Promise<BillingCounter> {
    const db = await this.getDb();
    const all = await this.getAllBillingCounters();

    let mainCounter = all.find((c) => c.code === 'POS-MAIN-01');
    if (!mainCounter) {
      mainCounter = {
        id: 'cnt-pos-main-01',
        code: 'POS-MAIN-01',
        name: 'Designated Wholesale POS Billing Counter',
        location: 'Main Showroom Billing Desk',
        isOnline: true,
        lastActive: new Date().toISOString(),
      };
      await this.saveBillingCounter(mainCounter);
    }

    // Safely remove any duplicate POS counters so that only the designated counter is used
    const tx = db.transaction('billingCounters', 'readwrite');
    const store = tx.objectStore('billingCounters');
    for (const c of all) {
      if (c.code !== 'POS-MAIN-01') {
        store.delete(c.id);
      }
    }
    store.put(mainCounter);

    try {
      localStorage.setItem('ACTIVE_BILLING_COUNTER', 'POS-MAIN-01');
    } catch {}
    notifyDbUpdated('billingCounters');
    return mainCounter;
  }

  // --------------------------------------------------------------------------
  // BACKUP & RESTORE (v3 - Includes Serial Users, Central Orders, Wishlist, Counters)
  // --------------------------------------------------------------------------

  private async getSettingsReadOnly(): Promise<AppSettings> {
    const fallback: AppSettings = {
      id: 'main',
      businessName: 'Vanguard Wholesale',
      tradingName: 'Vanguard Wholesale',
      panVatNumber: '601234567',
      address: 'New Road Garment Hub, Kathmandu, Nepal',
      phone: '+977-1-4220000',
      email: 'contact@vanguardwholesale.com',
      currency: 'NPR',
      currencySymbol: 'रू',
      invoicePrefix: 'INV-2026-',
      invoiceFooterNote: 'Thank you for your business. Wholesale goods sold in cash terms.',
      taxEnabled: true,
      defaultVatPercent: 13,
      allowNegativeStock: false,
      defaultLowStockThreshold: 15,
      thermalPrinterWidth: '80mm',
    };
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('appSettings')) return fallback;
    return new Promise((resolve) => {
      const tx = db.transaction('appSettings', 'readonly');
      const req = tx.objectStore('appSettings').get('main');
      req.onsuccess = () => resolve(req.result || fallback);
      req.onerror = () => resolve(fallback);
    });
  }

  async exportFullBackup(): Promise<{
    version: number;
    exportDate: string;
    products: ClothingProduct[];
    purchases: PurchaseRecord[];
    sales: CashSale[];
    stockMovements: StockMovement[];
    settings: AppSettings;
    customers?: WholesaleCustomer[];
    suppliers?: WholesaleSupplier[];
    expenses?: WholesaleExpense[];
    categories?: WholesaleCategory[];
    serialUsers?: SerialUserAccount[];
    centralOrders?: CentralOrder[];
    wishlists?: StorefrontWishlistItem[];
    billingCounters?: BillingCounter[];
    serialCounters?: SerialCounterRecord[];
    supplierPayments?: SupplierPaymentRecord[];
    customerAdvances?: CustomerAdvanceRecord[];
    accountingSettings?: AccountingSettings;
    packageAllocations?: PackageAllocationRecord[];
    matrixPlacements?: MatrixPlacementNode[];
    accountingCommissions?: AccountingCommissionRecord[];
    accountingSettlements?: AccountingSettlementRecord[];
    accountingAuditLogs?: AccountingAuditLogRecord[];
    matrixTrees?: MatrixTreeConfig[];
    matrixPlacementHistory?: MatrixPlacementHistoryRecord[];
    commissionRuleConfigs?: CommissionRuleConfig[];
    commissionConfigHistory?: CommissionConfigHistoryRecord[];
    systemCounters?: SystemCounterRecord[];
    businessRules?: BusinessRuleConfig[];
    businessRuleHistory?: BusinessRuleHistoryRecord[];
    binaryNodes?: BinaryTreeNode[];
    binaryMatchLogs?: BinaryMatchLogRecord[];
    commissionAdjustments?: CommissionAdjustmentRecord[];
    gpgMonthlyStates?: GpgMonthlyStateRecord[];
    tokenWallets?: TokenWalletRecord[];
    tokenVouchers?: TokenVoucherRecord[];
    entitlementLedgers?: EntitlementLedgerRecord[];
    tradeInquiries?: TradeInquiryRecord[];
  }> {
    const [
      products,
      purchases,
      sales,
      stockMovements,
      settings,
      customers,
      suppliers,
      expenses,
      categories,
      serialUsers,
      centralOrders,
      billingCounters,
      serialCounters,
      wishlists,
      supplierPayments,
      customerAdvances,
      accountingSettings,
      packageAllocations,
      matrixPlacements,
      accountingCommissions,
      accountingSettlements,
      accountingAuditLogs,
      matrixTrees,
      matrixPlacementHistory,
      commissionRuleConfigs,
      commissionConfigHistory,
      systemCounters,
      businessRules,
      businessRuleHistory,
      binaryNodes,
      binaryMatchLogs,
      commissionAdjustments,
      gpgMonthlyStates,
      tokenWallets,
      tokenVouchers,
      entitlementLedgers,
      tradeInquiries,
    ] = await Promise.all([
      this.getAllProducts(),
      this.getAllPurchases(),
      this.getAllSales(),
      this.getAllStockMovements(),
      this.getSettingsReadOnly(),
      this.getAllCustomers(),
      this.getAllSuppliers(),
      this.getAllExpenses(),
      this.getAllCategories(),
      this.getAllSerialUsers(),
      this.getAllCentralOrders(),
      this.getAllBillingCounters(),
      this.getAllSerialCounters(),
      this.getAllWishlists(),
      this.getAllSupplierPayments(),
      this.getAllCustomerAdvances(),
      this.getAccountingSettings(),
      this.getAllPackageAllocations(),
      this.getAllMatrixPlacements(),
      this.getAllAccountingCommissions(),
      this.getAllAccountingSettlements(),
      this.getAllAccountingAuditLogs(),
      this.getAllFromStore<MatrixTreeConfig>('matrixTrees'),
      this.getAllMatrixPlacementHistory(),
      this.getAllFromStore<CommissionRuleConfig>('commissionRuleConfigs'),
      this.getCommissionConfigHistory(),
      this.getAllFromStore<SystemCounterRecord>('systemCounters'),
      this.getAllFromStore<BusinessRuleConfig>('businessRules'),
      this.getBusinessRuleHistory(),
      this.getAllBinaryNodes(),
      this.getAllBinaryMatchLogs(),
      this.getAllCommissionAdjustments(),
      this.getAllGpgMonthlyStates(),
      this.getAllTokenWallets(),
      this.getAllTokenVouchers(),
      this.getAllEntitlementLedgers(),
      this.getAllTradeInquiries(),
    ]);

    return {
      version: 8,
      exportDate: new Date().toISOString(),
      products,
      purchases,
      sales,
      stockMovements,
      settings,
      customers,
      suppliers,
      expenses,
      categories,
      serialUsers,
      centralOrders,
      billingCounters,
      serialCounters,
      wishlists,
      supplierPayments,
      customerAdvances,
      accountingSettings,
      packageAllocations,
      matrixPlacements,
      accountingCommissions,
      accountingSettlements,
      accountingAuditLogs,
      matrixTrees,
      matrixPlacementHistory,
      commissionRuleConfigs,
      commissionConfigHistory,
      systemCounters,
      businessRules,
      businessRuleHistory,
      binaryNodes,
      binaryMatchLogs,
      commissionAdjustments,
      gpgMonthlyStates,
      tokenWallets,
      tokenVouchers,
      entitlementLedgers,
      tradeInquiries,
    };
  }

  validateBackupData(backupData: any): BackupValidationResult {
    if (!backupData || typeof backupData !== 'object' || Array.isArray(backupData)) {
      return { valid: false, error: 'Invalid file: The uploaded file does not contain a valid JSON backup object.' };
    }

    const version = typeof backupData.version === 'number' ? backupData.version : (backupData.version ? Number(backupData.version) : 0);
    if (!version || isNaN(version) || version <= 0) {
      return { valid: false, error: 'Incompatible backup: Missing or invalid schema version number.' };
    }

    if (!backupData.products || !Array.isArray(backupData.products) || !backupData.sales || !Array.isArray(backupData.sales)) {
      return {
        valid: false,
        error: 'Incompatible backup: Missing required "products" or "sales" collections. Database restoration aborted to protect existing records.',
      };
    }

    const collectionCounts: Record<string, number> = {};
    const presentCoreStores: string[] = [];
    const missingCoreStores: string[] = [];
    const presentExtendedStores: string[] = [];
    const missingExtendedStores: string[] = [];
    const presentStores: string[] = [];
    const missingStores: string[] = [];

    const coreSet = new Set(BACKUP_COLLECTIONS.map((c) => c.storeName));

    for (const col of ALL_BACKUP_COLLECTIONS) {
      const rawVal = col.storeName === 'appSettings'
        ? (backupData.settings !== undefined ? backupData.settings : backupData.appSettings)
        : backupData[col.jsonKey];
      const isCore = coreSet.has(col.storeName);

      if (rawVal === undefined || rawVal === null) {
        missingStores.push(col.storeName);
        if (isCore) missingCoreStores.push(col.storeName);
        else missingExtendedStores.push(col.storeName);
        collectionCounts[col.storeName] = 0;
      } else if (col.isObject) {
        if (typeof rawVal !== 'object' || Array.isArray(rawVal)) {
          return {
            valid: false,
            error: `Invalid collection type for "${col.jsonKey}": expected a settings configuration object.`,
          };
        }
        presentStores.push(col.storeName);
        if (isCore) presentCoreStores.push(col.storeName);
        else presentExtendedStores.push(col.storeName);
        collectionCounts[col.storeName] = 1;
      } else {
        if (!Array.isArray(rawVal)) {
          return {
            valid: false,
            error: `Invalid collection type for "${col.jsonKey}": expected an array of records.`,
          };
        }
        presentStores.push(col.storeName);
        if (isCore) presentCoreStores.push(col.storeName);
        else presentExtendedStores.push(col.storeName);
        collectionCounts[col.storeName] = rawVal.length;
      }
    }

    // Structural validation for products
    if (backupData.products.length > 0) {
      const sampleSize = Math.min(backupData.products.length, 50);
      for (let i = 0; i < sampleSize; i++) {
        const p = backupData.products[i];
        if (!p || typeof p !== 'object' || !p.id || !p.name || !Array.isArray(p.variants)) {
          return {
            valid: false,
            error: 'Corrupted backup file: Product record structure does not match Vanguard Wholesale format.',
          };
        }
      }
    }

    // Structural validation for sales
    if (backupData.sales.length > 0) {
      const sampleSize = Math.min(backupData.sales.length, 50);
      for (let i = 0; i < sampleSize; i++) {
        const s = backupData.sales[i];
        if (!s || typeof s !== 'object' || (!s.id && !s.invoiceNumber)) {
          return {
            valid: false,
            error: 'Corrupted backup file: Sales invoice record structure is invalid.',
          };
        }
      }
    }

    // Structural validation for customers if present
    if (Array.isArray(backupData.customers) && backupData.customers.length > 0) {
      const sampleSize = Math.min(backupData.customers.length, 50);
      for (let i = 0; i < sampleSize; i++) {
        const c = backupData.customers[i];
        if (!c || typeof c !== 'object' || !c.id || !c.name) {
          return {
            valid: false,
            error: 'Corrupted backup file: Customer directory record structure is invalid.',
          };
        }
      }
    }

    const isComplete16Stores = missingCoreStores.length === 0;
    const isComplete37Stores = missingStores.length === 0;
    const isLegacy16StoreBackup = isComplete16Stores && !isComplete37Stores;
    const isLegacyOrPartial = missingCoreStores.length > 0;
    const exportDate = typeof backupData.exportDate === 'string' ? backupData.exportDate : undefined;

    return {
      valid: true,
      version,
      exportDate,
      isComplete16Stores,
      isComplete37Stores,
      isLegacy16StoreBackup,
      isLegacyOrPartial,
      missingStores,
      presentStores,
      missingCoreStores,
      presentCoreStores,
      missingExtendedStores,
      presentExtendedStores,
      collectionCounts,
      summary: {
        version,
        exportDate: typeof backupData.exportDate === 'string' ? backupData.exportDate : undefined,
        isComplete16Stores,
        isComplete37Stores,
        isLegacy16StoreBackup,
        isLegacyOrPartial,
        missingStores,
        presentStores,
        missingCoreStores,
        presentCoreStores,
        missingExtendedStores,
        presentExtendedStores,
        collectionCounts,
        productsCount: collectionCounts.products || 0,
        purchasesCount: collectionCounts.purchases || 0,
        salesCount: collectionCounts.sales || 0,
        stockMovementsCount: collectionCounts.stockMovements || 0,
        customersCount: collectionCounts.customers || 0,
        suppliersCount: collectionCounts.suppliers || 0,
        expensesCount: collectionCounts.expenses || 0,
        categoriesCount: collectionCounts.categories || 0,
        serialUsersCount: collectionCounts.serialUsers || 0,
        centralOrdersCount: collectionCounts.centralOrders || 0,
        billingCountersCount: collectionCounts.billingCounters || 0,
        serialCountersCount: collectionCounts.serialCounters || 0,
        wishlistsCount: collectionCounts.wishlists || 0,
        supplierPaymentsCount: collectionCounts.supplierPayments || 0,
        customerAdvancesCount: collectionCounts.customerAdvances || 0,
        hasSettings: (collectionCounts.appSettings || 0) > 0,
      },
    };
  }

  async detectBackupCollisions(backupData: any): Promise<{
    totalCollisions: number;
    storeCollisions: Record<string, { count: number; collidingIds: string[] }>;
  }> {
    const storeCollisions: Record<string, { count: number; collidingIds: string[] }> = {};
    let totalCollisions = 0;

    if (!backupData || typeof backupData !== 'object') {
      return { totalCollisions: 0, storeCollisions: {} };
    }

    const db = await this.getDb();
    for (const col of ALL_BACKUP_COLLECTIONS) {
      if (!db.objectStoreNames.contains(col.storeName)) continue;
      if (col.isObject) continue;

      const items = backupData[col.jsonKey];
      if (!Array.isArray(items) || items.length === 0) continue;

      try {
        const existingKeys = await new Promise<IDBValidKey[]>((resolve) => {
          const tx = db.transaction(col.storeName, 'readonly');
          const store = tx.objectStore(col.storeName);
          const req = store.getAllKeys();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        });

        const keySet = new Set(existingKeys.map((k) => String(k)));
        const colliding: string[] = [];

        for (const item of items) {
          const id =
            col.storeName === 'serialCounters'
              ? item?.category
              : col.storeName === 'systemCounters'
              ? item?.key
              : item?.id;
          if (id !== undefined && id !== null && keySet.has(String(id))) {
            colliding.push(String(id));
          }
        }

        if (colliding.length > 0) {
          storeCollisions[col.storeName] = {
            count: colliding.length,
            collidingIds: colliding.slice(0, 10),
          };
          totalCollisions += colliding.length;
        }
      } catch {
        // Skip on error
      }
    }

    return { totalCollisions, storeCollisions };
  }

  async restoreFullBackup(
    backupData: any,
    options: RestoreBackupOptions = {}
  ): Promise<{
    success: boolean;
    error?: string;
    isLegacyOrPartial?: boolean;
    missingStores?: string[];
    restoredStores?: string[];
    preservedStores?: string[];
  }> {
    // 1. Strict pre-validation: NEVER clear existing database if backup is invalid
    const validation = this.validateBackupData(backupData);
    if (!validation.valid) {
      return { success: false, error: validation.error || 'Backup validation failed.' };
    }

    const mode = options.mode || (options.preserveAbsentStores ? 'legacy_merge' : 'full');

    // 2. Strict Full Backup Guard:
    // In full mode, missing collections are strictly rejected to prevent accidental silent wiping of unrepresented tables.
    if (mode === 'full' && !validation.isComplete16Stores) {
      const missingList = validation.missingStores || [];
      return {
        success: false,
        isLegacyOrPartial: true,
        missingStores: missingList,
        error: `Incomplete backup rejected: This backup file is missing ${missingList.length} collections (${missingList.join(', ')}). A full restore would permanently erase records in these collections. To restore this backup safely without erasing absent collections, select "Safe Legacy Import".`,
      };
    }

    const db = await this.getDb();

    // 3. Determine EXACT stores to touch vs preserve:
    const storesToTouch: string[] = [];
    const storesToPreserve: string[] = [];

    for (const col of BACKUP_COLLECTIONS) {
      if (db.objectStoreNames.contains(col.storeName)) {
        if (mode === 'full') {
          storesToTouch.push(col.storeName);
        } else {
          // legacy_merge: ONLY touch if present in backupData; preserve absent stores!
          if (validation.presentStores?.includes(col.storeName)) {
            storesToTouch.push(col.storeName);
          } else {
            storesToPreserve.push(col.storeName);
          }
        }
      }
    }

    const ACCOUNTING_BACKUP_STORES: Array<{ storeName: string; jsonKey: string; isObject?: boolean }> = [
      { storeName: 'accountingSettings', jsonKey: 'accountingSettings', isObject: true },
      { storeName: 'packageAllocations', jsonKey: 'packageAllocations' },
      { storeName: 'matrixPlacements', jsonKey: 'matrixPlacements' },
      { storeName: 'accountingCommissions', jsonKey: 'accountingCommissions' },
      { storeName: 'accountingSettlements', jsonKey: 'accountingSettlements' },
      { storeName: 'accountingAuditLogs', jsonKey: 'accountingAuditLogs' },
      { storeName: 'matrixTrees', jsonKey: 'matrixTrees' },
      { storeName: 'matrixPlacementHistory', jsonKey: 'matrixPlacementHistory' },
      { storeName: 'commissionRuleConfigs', jsonKey: 'commissionRuleConfigs' },
      { storeName: 'commissionConfigHistory', jsonKey: 'commissionConfigHistory' },
      { storeName: 'systemCounters', jsonKey: 'systemCounters' },
      { storeName: 'businessRules', jsonKey: 'businessRules' },
      { storeName: 'businessRuleHistory', jsonKey: 'businessRuleHistory' },
      { storeName: 'binaryNodes', jsonKey: 'binaryNodes' },
      { storeName: 'binaryMatchLogs', jsonKey: 'binaryMatchLogs' },
      { storeName: 'commissionAdjustments', jsonKey: 'commissionAdjustments' },
      { storeName: 'gpgMonthlyStates', jsonKey: 'gpgMonthlyStates' },
      { storeName: 'tokenWallets', jsonKey: 'tokenWallets' },
      { storeName: 'tokenVouchers', jsonKey: 'tokenVouchers' },
      { storeName: 'entitlementLedgers', jsonKey: 'entitlementLedgers' },
      { storeName: 'tradeInquiries', jsonKey: 'tradeInquiries' },
    ];

    for (const accCol of ACCOUNTING_BACKUP_STORES) {
      if (db.objectStoreNames.contains(accCol.storeName) && backupData[accCol.jsonKey] !== undefined) {
        storesToTouch.push(accCol.storeName);
      }
    }

    if (storesToTouch.length === 0) {
      return { success: false, error: 'No matching collections found to restore.' };
    }

    return new Promise((resolve) => {
      // Open atomic transaction ONLY over stores that will be modified
      const tx = db.transaction(storesToTouch, 'readwrite');

      try {
        // In full mode or when strategy is replace_collections (default), clear present stores.
        // When mergeStrategy is 'upsert_records', existing non-conflicting records are preserved and colliding IDs are updated.
        const shouldClearStores = mode === 'full' || options.mergeStrategy !== 'upsert_records';
        if (shouldClearStores) {
          for (const s of storesToTouch) {
            tx.objectStore(s).clear();
          }
        }

        // Repopulate products
        if (storesToTouch.includes('products') && Array.isArray(backupData.products)) {
          const prodStore = tx.objectStore('products');
          for (const p of backupData.products) {
            prodStore.put(p);
          }
        }

        // Repopulate purchases
        if (storesToTouch.includes('purchases') && Array.isArray(backupData.purchases)) {
          const purStore = tx.objectStore('purchases');
          for (const pur of backupData.purchases) {
            purStore.put(pur);
          }
        }

        // Repopulate sales
        if (storesToTouch.includes('sales') && Array.isArray(backupData.sales)) {
          const salesStore = tx.objectStore('sales');
          for (const s of backupData.sales) {
            salesStore.put(s);
          }
        }

        // Repopulate movements
        if (storesToTouch.includes('stockMovements') && Array.isArray(backupData.stockMovements)) {
          const movStore = tx.objectStore('stockMovements');
          for (const m of backupData.stockMovements) {
            movStore.put(m);
          }
        }

        // Repopulate settings
        if (storesToTouch.includes('appSettings')) {
          const rawSettings = backupData.settings !== undefined ? backupData.settings : backupData.appSettings;
          if (rawSettings && typeof rawSettings === 'object') {
            tx.objectStore('appSettings').put({
              ...rawSettings,
              id: 'main',
              lastBackupDate: new Date().toISOString(),
            });
          }
        }

        // Repopulate customers
        if (storesToTouch.includes('customers') && Array.isArray(backupData.customers)) {
          const custStore = tx.objectStore('customers');
          for (const c of backupData.customers) {
            custStore.put(c);
          }
        }

        // Repopulate suppliers
        if (storesToTouch.includes('suppliers') && Array.isArray(backupData.suppliers)) {
          const suppStore = tx.objectStore('suppliers');
          for (const supp of backupData.suppliers) {
            suppStore.put(supp);
          }
        }

        // Repopulate expenses
        if (storesToTouch.includes('expenses') && Array.isArray(backupData.expenses)) {
          const expStore = tx.objectStore('expenses');
          for (const exp of backupData.expenses) {
            expStore.put(exp);
          }
        }

        // Repopulate categories
        if (storesToTouch.includes('categories') && Array.isArray(backupData.categories)) {
          const catStore = tx.objectStore('categories');
          for (const cat of backupData.categories) {
            catStore.put(cat);
          }
        }

        // Repopulate serialUsers
        if (storesToTouch.includes('serialUsers') && Array.isArray(backupData.serialUsers)) {
          const userStore = tx.objectStore('serialUsers');
          for (const u of backupData.serialUsers) {
            userStore.put(u);
          }
        }

        // Repopulate centralOrders
        if (storesToTouch.includes('centralOrders') && Array.isArray(backupData.centralOrders)) {
          const orderStore = tx.objectStore('centralOrders');
          for (const o of backupData.centralOrders) {
            orderStore.put(o);
          }
        }

        // Repopulate wishlists
        if (storesToTouch.includes('wishlists') && Array.isArray(backupData.wishlists)) {
          const wishStore = tx.objectStore('wishlists');
          for (const w of backupData.wishlists) {
            wishStore.put(w);
          }
        }

        // Repopulate billingCounters
        if (storesToTouch.includes('billingCounters') && Array.isArray(backupData.billingCounters)) {
          const counterStore = tx.objectStore('billingCounters');
          for (const cnt of backupData.billingCounters) {
            counterStore.put(cnt);
          }
        }

        // Repopulate serialCounters
        if (storesToTouch.includes('serialCounters') && Array.isArray(backupData.serialCounters)) {
          const sCounterStore = tx.objectStore('serialCounters');
          for (const sc of backupData.serialCounters) {
            sCounterStore.put(sc);
          }
        }

        // Repopulate supplierPayments
        if (storesToTouch.includes('supplierPayments') && Array.isArray(backupData.supplierPayments)) {
          const spStore = tx.objectStore('supplierPayments');
          for (const sp of backupData.supplierPayments) {
            spStore.put(sp);
          }
        }

        // Repopulate customerAdvances
        if (storesToTouch.includes('customerAdvances') && Array.isArray(backupData.customerAdvances)) {
          const advStore = tx.objectStore('customerAdvances');
          for (const ca of backupData.customerAdvances) {
            advStore.put(ca);
          }
        }

        // Repopulate optional Accounting stores when present
        if (storesToTouch.includes('accountingSettings') && backupData.accountingSettings && typeof backupData.accountingSettings === 'object') {
          tx.objectStore('accountingSettings').put({ ...backupData.accountingSettings, id: 'main' });
        }
        if (storesToTouch.includes('packageAllocations') && Array.isArray(backupData.packageAllocations)) {
          const s = tx.objectStore('packageAllocations');
          for (const item of backupData.packageAllocations) s.put(item);
        }
        if (storesToTouch.includes('matrixPlacements') && Array.isArray(backupData.matrixPlacements)) {
          const s = tx.objectStore('matrixPlacements');
          for (const item of backupData.matrixPlacements) s.put(item);
        }
        if (storesToTouch.includes('accountingCommissions') && Array.isArray(backupData.accountingCommissions)) {
          const s = tx.objectStore('accountingCommissions');
          for (const item of backupData.accountingCommissions) s.put(item);
        }
        if (storesToTouch.includes('accountingSettlements') && Array.isArray(backupData.accountingSettlements)) {
          const s = tx.objectStore('accountingSettlements');
          for (const item of backupData.accountingSettlements) s.put(item);
        }
        if (storesToTouch.includes('accountingAuditLogs') && Array.isArray(backupData.accountingAuditLogs)) {
          const s = tx.objectStore('accountingAuditLogs');
          for (const item of backupData.accountingAuditLogs) s.put(item);
        }
        if (storesToTouch.includes('matrixTrees') && Array.isArray(backupData.matrixTrees)) {
          const s = tx.objectStore('matrixTrees');
          for (const item of backupData.matrixTrees) s.put(item);
        }
        if (storesToTouch.includes('matrixPlacementHistory') && Array.isArray(backupData.matrixPlacementHistory)) {
          const s = tx.objectStore('matrixPlacementHistory');
          for (const item of backupData.matrixPlacementHistory) s.put(item);
        }
        if (storesToTouch.includes('commissionRuleConfigs') && Array.isArray(backupData.commissionRuleConfigs)) {
          const s = tx.objectStore('commissionRuleConfigs');
          for (const item of backupData.commissionRuleConfigs) s.put(item);
        }
        if (storesToTouch.includes('commissionConfigHistory') && Array.isArray(backupData.commissionConfigHistory)) {
          const s = tx.objectStore('commissionConfigHistory');
          for (const item of backupData.commissionConfigHistory) s.put(item);
        }
        for (const extraStore of [
          'systemCounters',
          'businessRules',
          'businessRuleHistory',
          'binaryNodes',
          'binaryMatchLogs',
          'commissionAdjustments',
          'gpgMonthlyStates',
          'tokenWallets',
          'tokenVouchers',
          'entitlementLedgers',
          'tradeInquiries',
        ]) {
          if (storesToTouch.includes(extraStore) && Array.isArray(backupData[extraStore])) {
            const s = tx.objectStore(extraStore);
            for (const item of backupData[extraStore]) s.put(item);
          }
        }
      } catch (mutationErr: any) {
        tx.abort();
        resolve({
          success: false,
          error: `Restoration failed and was rolled back: ${mutationErr?.message || mutationErr}`,
        });
        return;
      }

      tx.oncomplete = () => {
        notifyDbUpdated('restore');
        resolve({
          success: true,
          restoredStores: storesToTouch,
          preservedStores: storesToPreserve,
        });
      };

      tx.onerror = () => {
        resolve({
          success: false,
          error: tx.error?.message || 'Transaction aborted or failed during restoration.',
        });
      };
    });
  }

  // --------------------------------------------------------------------------
  // INITIAL SEEDING (FROM LOCAL GARMENT DATA IF DB IS EMPTY)
  // --------------------------------------------------------------------------
  async seedInitialDataIfEmpty(initialProducts: ClothingProduct[]): Promise<void> {
    if (this.cleanTestMode) {
      return;
    }
    if (this.inFlightSeedPromise) {
      return this.inFlightSeedPromise;
    }
    const seedRun = (async () => {
      const db = await this.getDb();
      const existingCount = await new Promise<number>((resolve, reject) => {
        const tx = db.transaction('products', 'readonly');
        const req = tx.objectStore('products').count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => reject(req.error);
      });
      if (existingCount === 0 && initialProducts.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(['products', 'stockMovements'], 'readwrite');
          const prodStore = tx.objectStore('products');
          const movStore = tx.objectStore('stockMovements');

          for (const prod of initialProducts) {
            prodStore.put(prod);
            for (const variant of prod.variants) {
              movStore.put({
                id: `mov-init-${prod.id}-${variant.id}`,
                productId: prod.id,
                variantId: variant.id,
                productName: prod.name,
                sku: variant.sku,
                size: variant.size,
                color: variant.color,
                type: 'purchase',
                quantityDelta: variant.stock,
                stockBefore: 0,
                stockAfter: variant.stock,
                referenceId: 'INITIAL_STOCK',
                reason: 'Opening Inventory Stock',
                timestamp: new Date().toISOString(),
              });
            }
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      }
    })().finally(() => {
      this.inFlightSeedPromise = null;
    });
    this.inFlightSeedPromise = seedRun;
    return seedRun;
  }

  async seedAdditionalModulesIfEmpty(): Promise<void> {
    const db = await this.getDb();

    // 0. Safely retire/remove obsolete seeded products without touching historical sales/invoices.
    try {
      const [allProducts, allSales] = await Promise.all([
        this.getAllProducts(),
        this.getAllSales(),
      ]);
      const referencedProductIds = new Set<string>();
      for (const sale of allSales) {
        if (Array.isArray((sale as any).items)) {
          for (const item of (sale as any).items) {
            if (item?.productId) referencedProductIds.add(String(item.productId));
          }
        }
      }
      const obsoleteSet = new Set<string>(OBSOLETE_SEED_PRODUCT_IDS);
      const approvedCategoryNames = new Set<string>(
        ALL_FASHION_CATEGORIES.map((c) => c.category.toLowerCase())
      );
      const legacyCategoryNames = new Set<string>([
        'men’s formal suits', "men's formal suits",
        'men’s blazers', "men's blazers",
        'men’s down jackets', "men's down jackets",
        'men’s formal shirts', "men's formal shirts",
        'men’s formal trousers', "men's formal trousers",
        'men’s casual shirts', "men's casual shirts",
        'men’s jeans', "men's jeans",
        'men’s t-shirts', "men's t-shirts",
        'women’s sarees', "women's sarees",
        'women’s kurta sets', "women's kurta sets",
        'women’s lehengas', "women's lehengas",
        'women’s suits', "women's suits",
        'women’s shirts', "women's shirts",
        'women’s jeans', "women's jeans",
        'women’s trousers', "women's trousers",
      ]);
      for (const prod of allProducts) {
        const prodCatLower = String(prod.category || '').trim().toLowerCase();
        const isObsolete =
          obsoleteSet.has(prod.id) ||
          (legacyCategoryNames.has(prodCatLower) && !approvedCategoryNames.has(prodCatLower));
        if (!isObsolete) continue;
        if (referencedProductIds.has(prod.id)) {
          if (prod.isActive !== false) {
            await this.saveProduct({ ...prod, isActive: false, updatedAt: new Date().toISOString() });
          }
        } else {
          await this.deleteProduct(prod.id);
        }
      }
    } catch {
      // Never break app startup if historical inspection fails
    }

    // 1. Categories — remove obsolete seeded cat-fash-* entries and sync the 15 authoritative categories.
    const existingCats = await this.getAllCategories();
    const activeCodeSet = new Set(ALL_FASHION_CATEGORIES.map((c) => c.code.toLowerCase()));
    const obsoleteCodeSet = new Set(OBSOLETE_CATEGORY_CODES.map((c) => c.toLowerCase()));
    const remainingCats: WholesaleCategory[] = [];
    for (const cat of existingCats) {
      const code = (cat.code || '').toLowerCase();
      if (cat.id.startsWith('cat-fash-') && obsoleteCodeSet.has(code) && !activeCodeSet.has(code)) {
        await this.deleteCategory(cat.id);
      } else {
        remainingCats.push(cat);
      }
    }

    const existingByKey = new Set(
      remainingCats.map((c) => `${(c.department || '').toLowerCase()}::${c.name.toLowerCase()}`)
    );

    for (let i = 0; i < ALL_FASHION_CATEGORIES.length; i++) {
      const item = ALL_FASHION_CATEGORIES[i];
      const key = `${item.department.toLowerCase()}::${item.category.toLowerCase()}`;
      if (!existingByKey.has(key)) {
        await this.saveCategory({
          id: `cat-fash-${i + 1}-${item.code.toLowerCase()}`,
          name: item.category,
          code: item.code,
          department: item.department,
          description: item.description,
          createdAt: new Date().toISOString(),
        });
        existingByKey.add(key);
      }
    }

    // 1b. Idempotently ensure the 15 approved ELEVA catalogue products exist (never overwrite Admin edits).
    try {
      const currentProds = await this.getAllProducts();
      const existingProdIds = new Set(currentProds.map((p) => p.id));
      const existingProdSkus = new Set(currentProds.map((p) => (p.sku || '').trim().toUpperCase()));
      for (const seedProd of INITIAL_CLOTHING_PRODUCTS) {
        if (!existingProdIds.has(seedProd.id) && !existingProdSkus.has(seedProd.sku.toUpperCase())) {
          await this.saveProduct(seedProd);
          existingProdIds.add(seedProd.id);
          existingProdSkus.add(seedProd.sku.toUpperCase());
        }
      }
    } catch {
      // Never break startup if product seeding fails
    }

    // 2. Customers (Suppressed in Clean Test Mode)
    const existingCust = await this.getAllCustomers();
    if (existingCust.length === 0 && !this.cleanTestMode) {
      const now = new Date().toISOString();
      const defaultCustomers: WholesaleCustomer[] = [
        {
          id: 'cust-1',
          name: 'Rajesh Shrestha',
          category: 'C',
          serialNumber: 'C-0001',
          fourDigitCode: '0001',
          businessName: 'Kathmandu Fashion Point',
          phone: '9841234567',
          email: 'rajesh.kfp@gmail.com',
          panVat: '301298451',
          city: 'Kathmandu',
          address: 'Asan Bazar, Ward 27',
          notes: 'Frequent buyer of denim packs and Oxford shirts. Cash prompt.',
          status: 'active',
          registrationDate: now,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'cust-2',
          name: 'Sunita Gurung',
          category: 'B',
          serialNumber: 'B-0001',
          fourDigitCode: '0002',
          businessName: 'Pokhara Valley Collection',
          phone: '9856012345',
          email: 'pokhara.collection@gmail.com',
          city: 'Pokhara',
          address: 'Mahendrapool, Pokhara',
          notes: 'Buys winter hoodies and fleece jackets in bulk.',
          status: 'active',
          registrationDate: now,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'cust-3',
          name: 'Bikram Thapa',
          category: 'F',
          serialNumber: 'F-0001',
          fourDigitCode: '0003',
          businessName: 'Chitwan Garment Centre',
          phone: '9801234890',
          panVat: '601984210',
          city: 'Narayangarh',
          address: 'Lions Chowk, Narayangarh',
          notes: 'Orders in dozens. Prefers pack assortments.',
          status: 'active',
          registrationDate: now,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'cust-4',
          name: 'Bibek Shrestha',
          category: 'C',
          serialNumber: 'C-0002',
          fourDigitCode: '0004',
          businessName: 'Kathmandu Royal Boutique',
          phone: '9841234567',
          email: 'workbibek5@gmail.com',
          status: 'active',
          registrationDate: now,
          createdAt: now,
          updatedAt: now,
        },
      ];
      for (const c of defaultCustomers) {
        await this.saveCustomer(c);
      }
    } else {
      // Backfill fourDigitCode for existing customers if missing
      for (const c of existingCust) {
        if (!c.fourDigitCode) {
          c.fourDigitCode = await this.generateUniqueFourDigitCode();
          await this.saveCustomer(c);
        }
      }
    }

    // 3. Suppliers (Suppressed in Clean Test Mode)
    const existingSupp = await this.getAllSuppliers();
    if (existingSupp.length === 0 && !this.cleanTestMode) {
      const defaultSuppliers: WholesaleSupplier[] = [
        {
          id: 'supp-1',
          name: 'Himalayan Textile Mills',
          contactPerson: 'Suresh Agrawal',
          phone: '01-4351234',
          email: 'orders@himalayantextiles.com.np',
          city: 'Biratnagar',
          address: 'Mills Area, Biratnagar-13',
          category: 'Fabric & Mill Direct',
          notes: 'Primary supplier for 100% Egyptian Giza & Oxford cotton fabrics.',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'supp-2',
          name: 'Apex Knitwear Apparels',
          contactPerson: 'Deepak Sharma',
          phone: '01-5521980',
          city: 'Lalitpur',
          address: 'Patan Industrial Estate',
          category: 'Ready-made Garments',
          notes: 'Manufactures pre-shrunk combed cotton T-shirts and polos.',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'supp-3',
          name: 'Bagmati Denim Industries',
          contactPerson: 'Prakash Maharjan',
          phone: '01-4478901',
          city: 'Kathmandu',
          address: 'Balaju Industrial District',
          category: 'Denim Manufacturing',
          notes: 'Specialist in stone-wash and enzyme washed denim jeans.',
          createdAt: new Date().toISOString(),
        },
      ];
      for (const s of defaultSuppliers) {
        await this.saveSupplier(s);
      }
    }

    // 4. Sample Expenses (Suppressed in Clean Test Mode)
    const existingExp = await this.getAllExpenses();
    if (existingExp.length === 0 && !this.cleanTestMode) {
      const today = new Date().toISOString().slice(0, 10);
      const defaultExpenses: WholesaleExpense[] = [
        {
          id: 'exp-1',
          date: today,
          category: 'Shop Rent',
          amount: 25000,
          description: 'Monthly warehouse and counter shop rent',
          voucherNumber: 'VCH-001',
          paymentMethod: 'cash',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'exp-2',
          date: today,
          category: 'Cargo / Freight',
          amount: 3800,
          description: 'Biratnagar mill consignment freight & unloading labour',
          voucherNumber: 'VCH-002',
          paymentMethod: 'cash',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'exp-3',
          date: today,
          category: 'Staff Tea & Meals',
          amount: 650,
          description: 'Daily counter tea and lunch for helper',
          voucherNumber: 'VCH-003',
          paymentMethod: 'cash',
          createdAt: new Date().toISOString(),
        },
      ];
      for (const e of defaultExpenses) {
        await this.saveExpense(e);
      }
    }

    // 5. Billing Counters (Workstations)
    const existingCounters = await this.getAllBillingCounters();
    if (existingCounters.length === 0) {
      const defaultCounters: BillingCounter[] = [
        {
          id: 'cnt-1',
          code: 'COUNTER-01',
          name: 'Terminal 1 - Main Front Counter',
          location: 'Kathmandu Showroom Ground Floor',
          isOnline: true,
          lastActive: new Date().toISOString(),
        },
        {
          id: 'cnt-2',
          code: 'COUNTER-02',
          name: 'Terminal 2 - Wholesale Floor Desk',
          location: 'Kathmandu 1st Floor B2B Area',
          isOnline: true,
          lastActive: new Date().toISOString(),
        },
        {
          id: 'cnt-3',
          code: 'COUNTER-03',
          name: 'Terminal 3 - Warehouse Dispatch Desk',
          location: 'Kathmandu Logistics & Cargo Bay',
          isOnline: true,
          lastActive: new Date().toISOString(),
        },
      ];
      for (const cnt of defaultCounters) {
        await this.saveBillingCounter(cnt);
      }
    }

    // 6. Serial Users (Unique User Numbers for C / B / F Logins; Suppressed in Clean Test Mode)
    const existingUsers = await this.getAllSerialUsers();
    if (existingUsers.length === 0 && !this.cleanTestMode) {
      const saltC1 = 'salt_c_0001';
      const hashC1 = await hashPassword('Wholesale2026!', saltC1);

      const saltB1 = 'salt_b_0001';
      const hashB1 = await hashPassword('Wholesale2026!', saltB1);

      const saltF1 = 'salt_f_0001';
      const hashF1 = await hashPassword('Wholesale2026!', saltF1);

      const saltC2 = 'salt_c_0002';
      const hashC2 = await hashPassword('Wholesale2026!', saltC2);

      const saltC = 'salt_c_10023';
      const hashC = await hashPassword('Wholesale2026!', saltC);

      const defaultUsers: SerialUserAccount[] = [
        {
          id: 'usr-1',
          userNumber: 'C-0001',
          customerId: 'cust-1',
          customerName: 'Rajesh Shrestha',
          businessName: 'Kathmandu Fashion Point',
          phone: '9841234567',
          email: 'rajesh.kfp@gmail.com',
          category: 'C',
          status: 'active',
          passwordHash: hashC1,
          salt: saltC1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'usr-2',
          userNumber: 'B-0001',
          customerId: 'cust-2',
          customerName: 'Sunita Gurung',
          businessName: 'Pokhara Valley Collection',
          phone: '9856012345',
          email: 'pokhara.collection@gmail.com',
          category: 'B',
          status: 'active',
          passwordHash: hashB1,
          salt: saltB1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'usr-3',
          userNumber: 'F-0001',
          customerId: 'cust-3',
          customerName: 'Bikram Thapa',
          businessName: 'Chitwan Garment Centre',
          phone: '9801234890',
          email: 'chitwan.garment@gmail.com',
          category: 'F',
          status: 'active',
          passwordHash: hashF1,
          salt: saltF1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'usr-4',
          userNumber: 'C-0002',
          customerId: 'cust-4',
          customerName: 'Bibek Shrestha',
          businessName: 'Kathmandu Royal Boutique',
          phone: '9841234567',
          email: 'workbibek5@gmail.com',
          category: 'C',
          status: 'active',
          passwordHash: hashC2,
          salt: saltC2,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'usr-compat-c',
          userNumber: 'C-10023',
          customerId: 'cust-4',
          customerName: 'Bibek Shrestha',
          businessName: 'Kathmandu Royal Boutique',
          phone: '9841234567',
          email: 'workbibek5@gmail.com',
          category: 'C',
          status: 'active',
          passwordHash: hashC,
          salt: saltC,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];

      for (const u of defaultUsers) {
        await this.saveSerialUser(u);
      }
    }

    // Initialize serial counters if empty (start at 0 in Clean Test Mode)
    const existingCountersList = await this.getAllSerialCounters();
    if (existingCountersList.length === 0) {
      const now = new Date().toISOString();
      const db = await this.getDb();
      const tx = db.transaction('serialCounters', 'readwrite');
      const store = tx.objectStore('serialCounters');
      store.put({ category: 'C', lastNumber: this.cleanTestMode ? 0 : 2, updatedAt: now });
      store.put({ category: 'B', lastNumber: this.cleanTestMode ? 0 : 1, updatedAt: now });
      store.put({ category: 'F', lastNumber: this.cleanTestMode ? 0 : 1, updatedAt: now });
    }

    // 7. Sample Central Orders (Suppressed in Clean Test Mode)
    const existingOrders = await this.getAllCentralOrders();
    if (existingOrders.length === 0 && !this.cleanTestMode) {
      const allProds = await this.getAllProducts();
      const p1 = allProds[0] || {
        id: 'p-seed-1',
        name: 'Monarch Italian Cut Blazer',
        sku: 'BLZ-ITL-01',
        unit: 'pcs',
        sellingPrice: 4200,
        variants: [{ id: 'v-1', size: '40', color: 'Midnight Navy', sku: 'BLZ-NAV-40', stock: 25 }],
      };
      const p2 = allProds[1] || {
        id: 'p-seed-2',
        name: 'Executive 100% Giza Oxford Shirt',
        sku: 'SHT-GZA-01',
        unit: 'pcs',
        sellingPrice: 1250,
        variants: [{ id: 'v-2', size: 'M', color: 'Crisp White', sku: 'SHT-WHT-M', stock: 40 }],
      };

      const now = new Date();
      const sampleOrders: CentralOrder[] = [
        {
          id: 'ord-central-1',
          orderNumber: 'ORD-2026-00101',
          userNumber: 'C-0001',
          customerId: 'cust-1',
          customerName: 'Bibek Shrestha',
          businessName: 'Kathmandu Royal Boutique',
          customerCategory: 'C',
          status: 'Pending Approval',
          submissionDate: new Date(now.getTime() - 2 * 3600 * 1000).toISOString(),
          shippingAddress: 'Asan Bazar, Ward 27, Kathmandu',
          contactPhone: '9841234567',
          customerNotes: 'Please ensure crisp packaging for wedding season showcase.',
          items: [
            {
              id: 'item-1',
              productId: p1.id,
              variantId: p1.variants[0]?.id || 'v-1',
              productName: p1.name,
              sku: p1.variants[0]?.sku || p1.sku,
              size: p1.variants[0]?.size || '40',
              color: p1.variants[0]?.color || 'Navy',
              unit: p1.unit,
              requestedQuantity: 5,
              approvedQuantity: 5,
              billedQuantity: 0,
              unitPrice: p1.sellingPrice,
              lineTotal: 5 * p1.sellingPrice,
            },
            {
              id: 'item-2',
              productId: p2.id,
              variantId: p2.variants[0]?.id || 'v-2',
              productName: p2.name,
              sku: p2.variants[0]?.sku || p2.sku,
              size: p2.variants[0]?.size || 'M',
              color: p2.variants[0]?.color || 'White',
              unit: p2.unit,
              requestedQuantity: 10,
              approvedQuantity: 10,
              billedQuantity: 0,
              unitPrice: p2.sellingPrice,
              lineTotal: 10 * p2.sellingPrice,
            },
          ],
          subtotal: 5 * p1.sellingPrice + 10 * p2.sellingPrice,
          gstPercent: 13,
          gstAmount: Math.round(((5 * p1.sellingPrice + 10 * p2.sellingPrice) * 13) / 100),
          grandTotal:
            5 * p1.sellingPrice +
            10 * p2.sellingPrice +
            Math.round(((5 * p1.sellingPrice + 10 * p2.sellingPrice) * 13) / 100),
          auditTrail: [
            {
              timestamp: new Date(now.getTime() - 2 * 3600 * 1000).toISOString(),
              action: 'Order Submitted',
              performedBy: 'Client (User C-10023)',
              details: 'Submitted wholesale order via Customer Storefront.',
            },
          ],
        },
        {
          id: 'ord-central-2',
          orderNumber: 'ORD-2026-00102',
          userNumber: 'B-20045',
          customerId: 'cust-2',
          customerName: 'Sunita Gurung',
          businessName: 'Pokhara Fashion Traders',
          customerCategory: 'B',
          status: 'Approved',
          submissionDate: new Date(now.getTime() - 24 * 3600 * 1000).toISOString(),
          shippingAddress: 'Mahendrapool, Pokhara',
          contactPhone: '9856012345',
          items: [
            {
              id: 'item-21',
              productId: p2.id,
              variantId: p2.variants[0]?.id || 'v-2',
              productName: p2.name,
              sku: p2.variants[0]?.sku || p2.sku,
              size: p2.variants[0]?.size || 'M',
              color: p2.variants[0]?.color || 'White',
              unit: p2.unit,
              requestedQuantity: 15,
              approvedQuantity: 15,
              billedQuantity: 0,
              unitPrice: p2.sellingPrice,
              lineTotal: 15 * p2.sellingPrice,
            },
          ],
          subtotal: 15 * p2.sellingPrice,
          gstPercent: 13,
          gstAmount: Math.round((15 * p2.sellingPrice * 13) / 100),
          grandTotal: 15 * p2.sellingPrice + Math.round((15 * p2.sellingPrice * 13) / 100),
          approvedByStaff: 'Admin Desk',
          approvedDate: new Date(now.getTime() - 20 * 3600 * 1000).toISOString(),
          auditTrail: [
            {
              timestamp: new Date(now.getTime() - 24 * 3600 * 1000).toISOString(),
              action: 'Order Submitted',
              performedBy: 'Client (User B-20045)',
              details: 'Submitted wholesale order for 15 packs.',
            },
            {
              timestamp: new Date(now.getTime() - 20 * 3600 * 1000).toISOString(),
              action: 'Order Approved',
              performedBy: 'Admin Desk',
              counterId: 'COUNTER-01',
              details: 'Approved requested quantities. Ready for billing.',
            },
          ],
        },
      ];

      for (const ord of sampleOrders) {
        await this.saveCentralOrder(ord);
      }
    }
  }

  // --------------------------------------------------------------------------
  // ADMIN ACCOUNTING MODULE (C-PACKAGE, COMMISSION POOL, RAPID MONEY, MATRIX, 11.11% GOV TAX)
  // --------------------------------------------------------------------------

  getDefaultAccountingSettings(): AccountingSettings {
    return {
      id: 'main',
      cPackagePriceBeforeGst: 101000,
      productStockCostAllocation: 40400, // 40% approved Product Entitlement
      commissionPoolAllocation: 38770, // Rapid Money ₹20,860 + Direct ₹17,910 (L1–L5 configurable)
      companyProfitAllocation: 0,
      unallocatedReserveAllocation: 21830, // Locked Reserve ₹21,830
      directUplineAmount: 17910, // Paid strictly to Sponsor (never Matrix Parent)
      gstPercent: 0, // Pending package-specific confirmation
      rapidMoneyAmount: 20860, // Approved Package C Rapid Money to buyer
      govDeductionPercent: 0, // Pending TDS confirmation (10% vs 11.11%)
      matrixMaxDirectPositions: 4,
      passUpMissingLevelsToUpperEligible: true,
      passUpUnreachedBeyondRootToTopEligible: false,
      matrixLevelRates: [5, 10, 8, 7, 6, 0, 0, 0].map((pct, idx) => ({
        level: idx + 1,
        amount: Math.round((101000 * pct) / 100),
        isActive: idx < 5,
      })),
      updatedAt: new Date().toISOString(),
      updatedBy: 'System Default',
    };
  }

  async getAccountingSettings(): Promise<AccountingSettings> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('accountingSettings')) {
      return this.getDefaultAccountingSettings();
    }
    return new Promise((resolve) => {
      const tx = db.transaction('accountingSettings', 'readonly');
      const req = tx.objectStore('accountingSettings').get('main');
      req.onsuccess = () => {
        if (req.result) {
          resolve(req.result);
        } else {
          resolve(this.getDefaultAccountingSettings());
        }
      };
      req.onerror = () => resolve(this.getDefaultAccountingSettings());
    });
  }

  async saveAccountingSettings(
    nextSettings: Omit<AccountingSettings, 'id' | 'updatedAt'>,
    actor = 'Admin'
  ): Promise<{ success: boolean; settings?: AccountingSettings; error?: string }> {
    const base = roundMoney(nextSettings.cPackagePriceBeforeGst);
    const stockCost = roundMoney(nextSettings.productStockCostAllocation);
    const pool = roundMoney(nextSettings.commissionPoolAllocation);
    const profit = roundMoney(nextSettings.companyProfitAllocation);
    const unallocatedReserve = roundMoney(nextSettings.unallocatedReserveAllocation ?? 0);
    const directUpline = roundMoney(nextSettings.directUplineAmount ?? 0);
    const gst = roundMoney(nextSettings.gstPercent);
    const rapid = roundMoney(nextSettings.rapidMoneyAmount);
    const govPct = roundMoney(nextSettings.govDeductionPercent);
    const maxDirect = Math.floor(Number(nextSettings.matrixMaxDirectPositions));

    if (base <= 0 || stockCost < 0 || pool < 0 || profit < 0 || unallocatedReserve < 0) {
      return { success: false, error: 'Package price and allocation amounts must be valid non-negative numbers.' };
    }
    if (Math.abs(stockCost + pool + profit + unallocatedReserve - base) > 0.01) {
      return {
        success: false,
        error: `Allocation mismatch: Stock Cost (${stockCost}) + Commission Pool (${pool}) + Company Profit (${profit}) + Unallocated Hold (${unallocatedReserve}) must equal C Package price before GST (${base}).`,
      };
    }
    if (gst < 0 || gst > 100) {
      return { success: false, error: 'GST percentage must be between 0% and 100%.' };
    }
    if (rapid < 0 || rapid > pool) {
      return {
        success: false,
        error: `Rapid Money (${rapid}) cannot exceed the Commission Pool allocation (${pool}).`,
      };
    }
    if (govPct < 0 || govPct > 100) {
      return { success: false, error: 'Government Deduction % must be between 0% and 100%.' };
    }
    if (!Number.isFinite(maxDirect) || maxDirect < 1 || maxDirect > 10) {
      return { success: false, error: 'Matrix direct placement positions must be between 1 and 10.' };
    }

    const rates = (nextSettings.matrixLevelRates || []).slice(0, 8).map((r, i) => ({
      level: i + 1,
      amount: Math.max(0, roundMoney(r.amount)),
      isActive: Boolean(r.isActive),
    }));
    while (rates.length < 8) {
      rates.push({ level: rates.length + 1, amount: 0, isActive: true });
    }

    const activeMatrixSum = roundMoney(
      rates.reduce((sum, r) => sum + (r.isActive ? r.amount : 0), 0)
    );
    const maxMatrixBudget = roundMoney(pool - rapid);
    if (activeMatrixSum > maxMatrixBudget + 0.01) {
      return {
        success: false,
        error: `Active Level 1–8 Matrix sum (${activeMatrixSum}) exceeds remaining Matrix Pool per package (${maxMatrixBudget} = Commission Pool ${pool} - Rapid Money ${rapid}).`,
      };
    }

    const record: AccountingSettings = {
      id: 'main',
      cPackagePriceBeforeGst: base,
      productStockCostAllocation: stockCost,
      commissionPoolAllocation: pool,
      companyProfitAllocation: profit,
      unallocatedReserveAllocation: unallocatedReserve,
      directUplineAmount: directUpline,
      gstPercent: gst,
      rapidMoneyAmount: rapid,
      govDeductionPercent: govPct,
      matrixMaxDirectPositions: maxDirect,
      passUpMissingLevelsToUpperEligible: Boolean(nextSettings.passUpMissingLevelsToUpperEligible),
      passUpUnreachedBeyondRootToTopEligible: Boolean(nextSettings.passUpUnreachedBeyondRootToTopEligible),
      matrixLevelRates: rates,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
    };

    const db = await this.getDb();
    const todayStr = new Date().toISOString().slice(0, 10);
    return new Promise((resolve) => {
      const stores = [
        'accountingSettings',
        'accountingAuditLogs',
        'commissionRuleConfigs',
        'commissionConfigHistory',
        'matrixPlacements',
        'matrixTrees',
      ].filter((s) => db.objectStoreNames.contains(s));
      const tx = db.transaction(stores, 'readwrite');
      let txError: string | undefined;

      const finishPut = () => {
        tx.objectStore('accountingSettings').put(record);

        if (stores.includes('commissionRuleConfigs') && stores.includes('commissionConfigHistory')) {
          const ruleStore = tx.objectStore('commissionRuleConfigs');
          const histStore = tx.objectStore('commissionConfigHistory');
          const activeReq = ruleStore.get('active');
          activeReq.onsuccess = () => {
            const histAllReq = histStore.getAll();
            histAllReq.onsuccess = () => {
              const existingRuleCfg: CommissionRuleConfig =
                activeReq.result || this.getDefaultCommissionRuleConfig();
              const allHist = (histAllReq.result || []) as CommissionConfigHistoryRecord[];
              const maxHistVer = allHist.reduce((m, h) => Math.max(m, h.version || 0), 0);
              const nextVersion = Math.max(existingRuleCfg.version || 1, maxHistVer) + 1;

              const updatedRules: CommissionRuleItem[] = existingRuleCfg.rules.map((r) => {
                if (r.category === 'rapid_money') {
                  return {
                    ...r,
                    calculationMethod: 'fixed_amount',
                    allowCombinedMode: false,
                    percentage: 0,
                    fixedAmount: rapid,
                    effectiveDate: todayStr,
                    isEnabled: true,
                  };
                }
                if (r.category === 'level' && r.level && r.level >= 1 && r.level <= 8) {
                  const match = rates.find((mr) => mr.level === r.level);
                  if (match) {
                    return {
                      ...r,
                      calculationMethod: 'fixed_amount',
                      allowCombinedMode: false,
                      percentage: 0,
                      fixedAmount: match.amount,
                      effectiveDate: todayStr,
                      isEnabled: match.isActive,
                    };
                  }
                }
                return r;
              });

              const syncedRuleCfg: CommissionRuleConfig = {
                ...existingRuleCfg,
                id: 'active',
                version: nextVersion,
                effectiveDate: todayStr,
                packageBaseAmount: base,
                commissionPoolAmount: pool,
                rapidMoneyAmount: rapid,
                govDeductionPercent: govPct,
                collapseMissingLevels: record.passUpMissingLevelsToUpperEligible,
                collapseToUpperEligible: record.passUpUnreachedBeyondRootToTopEligible,
                poolOverflowAuthorized: false,
                rules: updatedRules,
                updatedAt: record.updatedAt,
                updatedBy: actor,
                changeReason: 'Synced from Accounting Settings update',
              };

              ruleStore.put(syncedRuleCfg);
              histStore.put({
                id: `cch-${Date.now()}-acc-${Math.random().toString(36).slice(2, 6)}`,
                version: nextVersion,
                ruleId: 'accounting-sync',
                ruleCode: 'ACC_SETTINGS_SYNC',
                ruleName: 'Accounting Settings & L1-L8 Rate Sync',
                previousMethod: 'fixed_amount',
                newMethod: 'fixed_amount',
                previousPercentage: 0,
                newPercentage: 0,
                previousAmount: existingRuleCfg.commissionPoolAmount,
                newAmount: pool,
                changedBy: actor,
                changedAt: record.updatedAt,
                effectiveDate: todayStr,
                reason: 'Synced from Accounting Settings update',
                snapshotConfig: syncedRuleCfg,
              } satisfies CommissionConfigHistoryRecord);
            };
          };
        }

        if (stores.includes('matrixTrees')) {
          const tStore = tx.objectStore('matrixTrees');
          const tReq = tStore.get('main');
          tReq.onsuccess = () => {
            if (tReq.result) {
              tStore.put({
                ...tReq.result,
                positionsPerParent: maxDirect,
                updatedAt: record.updatedAt,
                updatedBy: actor,
              });
            }
          };
        }

        tx.objectStore('accountingAuditLogs').put({
          id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: record.updatedAt,
          action: 'SETTINGS_UPDATED',
          actor,
          entityId: 'main',
          details: `Updated Accounting Rules: C Package ${base} (${stockCost}/${pool}/${profit}), GST ${gst}%, Rapid Money ${rapid}, Gov Deduction ${govPct}%, Matrix L1-L8 total ${activeMatrixSum}.`,
          amountInvolved: base,
        } satisfies AccountingAuditLogRecord);
      };

      if (stores.includes('matrixPlacements')) {
        const mReq = tx.objectStore('matrixPlacements').getAll();
        mReq.onsuccess = () => {
          const mainNodes = ((mReq.result || []) as MatrixPlacementNode[]).filter(
            (n) => (n.treeId || 'main') === 'main' && n.parentCustomerId !== null
          );
          const maxOccupiedSlot = mainNodes.reduce(
            (mx, n) => Math.max(mx, n.positionIndex || 1),
            0
          );
          if (maxOccupiedSlot > maxDirect) {
            txError = `Cannot shrink Matrix Direct Positions to ${maxDirect}: existing members in primary matrix occupy slot #${maxOccupiedSlot}.`;
            tx.abort();
            return;
          }
          finishPut();
        };
      } else {
        finishPut();
      }

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, settings: record });
        }
      };
      tx.onerror = () =>
        resolve({ success: false, error: txError || tx.error?.message || 'Failed to save accounting settings.' });
      tx.onabort = () =>
        resolve({ success: false, error: txError || tx.error?.message || 'Failed to save accounting settings.' });
    });
  }

  async getAllPackageAllocations(): Promise<PackageAllocationRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('packageAllocations')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('packageAllocations', 'readonly');
      const req = tx.objectStore('packageAllocations').getAll();
      req.onsuccess = () =>
        resolve(
          (req.result || []).sort((a: PackageAllocationRecord, b: PackageAllocationRecord) =>
            b.createdAt.localeCompare(a.createdAt)
          )
        );
      req.onerror = () => reject(req.error);
    });
  }

  async getAllMatrixPlacements(): Promise<MatrixPlacementNode[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('matrixPlacements')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('matrixPlacements', 'readonly');
      const req = tx.objectStore('matrixPlacements').getAll();
      req.onsuccess = () =>
        resolve(
          (req.result || []).sort(
            (a: MatrixPlacementNode, b: MatrixPlacementNode) => a.positionNumber - b.positionNumber
          )
        );
      req.onerror = () => reject(req.error);
    });
  }

  async getAllAccountingCommissions(): Promise<AccountingCommissionRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('accountingCommissions')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('accountingCommissions', 'readonly');
      const req = tx.objectStore('accountingCommissions').getAll();
      req.onsuccess = () =>
        resolve(
          (req.result || []).sort((a: AccountingCommissionRecord, b: AccountingCommissionRecord) =>
            b.createdAt.localeCompare(a.createdAt)
          )
        );
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Read-only indexed lookup for a single customer's commissions (uses existing by_recipient index).
   */
  async getAccountingCommissionsByRecipient(
    recipientCustomerId: string
  ): Promise<AccountingCommissionRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('accountingCommissions')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('accountingCommissions', 'readonly');
      const store = tx.objectStore('accountingCommissions');
      const req = store.indexNames.contains('by_recipient')
        ? store.index('by_recipient').getAll(recipientCustomerId)
        : store.getAll();
      req.onsuccess = () => {
        const rows: AccountingCommissionRecord[] = req.result || [];
        const filtered = store.indexNames.contains('by_recipient')
          ? rows
          : rows.filter((r) => r.recipientCustomerId === recipientCustomerId);
        resolve(filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getAllAccountingSettlements(): Promise<AccountingSettlementRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('accountingSettlements')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('accountingSettlements', 'readonly');
      const req = tx.objectStore('accountingSettlements').getAll();
      req.onsuccess = () =>
        resolve(
          (req.result || []).sort((a: AccountingSettlementRecord, b: AccountingSettlementRecord) =>
            b.settledAt.localeCompare(a.settledAt)
          )
        );
      req.onerror = () => reject(req.error);
    });
  }

  async getAllAccountingAuditLogs(): Promise<AccountingAuditLogRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('accountingAuditLogs')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('accountingAuditLogs', 'readonly');
      const req = tx.objectStore('accountingAuditLogs').getAll();
      req.onsuccess = () =>
        resolve(
          (req.result || []).sort((a: AccountingAuditLogRecord, b: AccountingAuditLogRecord) =>
            b.timestamp.localeCompare(a.timestamp)
          )
        );
      req.onerror = () => reject(req.error);
    });
  }

  async placeMemberInMatrix(
    customerId: string,
    sponsorCustomerId?: string | null,
    actor = 'Admin'
  ): Promise<{ success: boolean; placement?: MatrixPlacementNode; error?: string }> {
    return this.placeMemberInMatrixAdvanced({
      treeId: 'main',
      customerId,
      sponsorCustomerId,
      placementMode: 'automatic_bfs',
      actor,
      reason: 'Commission/Accounting automatic matrix placement',
    });
  }

  getDefaultMatrixTreeConfig(treeId = 'main'): MatrixTreeConfig {
    const now = new Date().toISOString();
    return {
      id: treeId,
      treeName: treeId === 'main' ? 'Primary Wholesale C-Package Matrix' : `Wholesale Matrix (${treeId})`,
      matrixType: 'quad_matrix',
      positionsPerParent: 4,
      maxDepth: 8,
      placementMode: 'manual',
      allowAutoSpillover: true,
      sponsorMustBeActive: false,
      sponsorCanDifferFromParent: true,
      branchLabelStyle: 'numeric',
      eligibleCategories: ['C'],
      requireActiveApprovedMember: true,
      headCustomerId: null,
      createdAt: now,
      updatedAt: now,
      updatedBy: 'System Default',
    };
  }

  async getAllMatrixTrees(): Promise<MatrixTreeConfig[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('matrixTrees')) {
      return [this.getDefaultMatrixTreeConfig('main')];
    }
    return new Promise((resolve) => {
      const tx = db.transaction('matrixTrees', 'readonly');
      const req = tx.objectStore('matrixTrees').getAll();
      req.onsuccess = () => {
        const list = (req.result || []) as MatrixTreeConfig[];
        if (!list.some((t) => t.id === 'main')) {
          list.unshift(this.getDefaultMatrixTreeConfig('main'));
        }
        resolve(list);
      };
      req.onerror = () => resolve([this.getDefaultMatrixTreeConfig('main')]);
    });
  }

  async saveMatrixTreeConfig(
    config: Omit<MatrixTreeConfig, 'createdAt' | 'updatedAt'> & { createdAt?: string },
    actor = 'Admin'
  ): Promise<{ success: boolean; tree?: MatrixTreeConfig; error?: string }> {
    const pos = Math.floor(Number(config.positionsPerParent));
    const depth = Math.floor(Number(config.maxDepth));
    if (!config.treeName || !config.treeName.trim()) {
      return { success: false, error: 'Matrix tree name is required.' };
    }
    if (!Number.isFinite(pos) || pos < 1 || pos > 12) {
      return { success: false, error: 'Positions per parent must be between 1 and 12.' };
    }
    if (!Number.isFinite(depth) || depth < 1 || depth > 20) {
      return { success: false, error: 'Maximum tree depth (levels) must be between 1 and 20.' };
    }
    if (!config.eligibleCategories || config.eligibleCategories.length === 0) {
      return { success: false, error: 'Select at least one eligible package category (C, B, or F).' };
    }

    const db = await this.getDb();
    const now = new Date().toISOString();
    const record: MatrixTreeConfig = {
      id: config.id || `tree-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      treeName: config.treeName.trim(),
      matrixType: config.matrixType,
      positionsPerParent: pos,
      maxDepth: depth,
      placementMode: config.placementMode,
      allowAutoSpillover: Boolean(config.allowAutoSpillover),
      sponsorMustBeActive: Boolean(config.sponsorMustBeActive),
      sponsorCanDifferFromParent: config.sponsorCanDifferFromParent !== false,
      branchLabelStyle: config.branchLabelStyle || 'numeric',
      eligibleCategories: [...config.eligibleCategories],
      requireActiveApprovedMember: config.requireActiveApprovedMember !== false,
      headCustomerId: config.headCustomerId || null,
      createdAt: config.createdAt || now,
      updatedAt: now,
      updatedBy: actor,
    };

    return new Promise((resolve) => {
      const stores: string[] = ['matrixTrees', 'accountingAuditLogs'];
      if (db.objectStoreNames.contains('matrixPlacements')) {
        stores.push('matrixPlacements');
      }
      if (record.id === 'main' && db.objectStoreNames.contains('accountingSettings')) {
        stores.push('accountingSettings');
      }
      const tx = db.transaction(stores, 'readwrite');
      let txError: string | undefined;

      const persistConfigAndLabels = () => {
        tx.objectStore('matrixTrees').put(record);
        tx.objectStore('accountingAuditLogs').put({
          id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: now,
          action: 'MATRIX_STRUCTURE_UPDATED',
          actor,
          entityId: record.id,
          details: `Updated Matrix "${record.treeName}": Type=${record.matrixType}, Width=${pos} positions/parent, MaxDepth=${depth}, Style=${record.branchLabelStyle}, PlacementMode=${record.placementMode}.`,
        } satisfies AccountingAuditLogRecord);

        if (stores.includes('accountingSettings')) {
          const sReq = tx.objectStore('accountingSettings').get('main');
          sReq.onsuccess = () => {
            const accCfg: AccountingSettings = sReq.result || this.getDefaultAccountingSettings();
            tx.objectStore('accountingSettings').put({
              ...accCfg,
              matrixMaxDirectPositions: pos,
              updatedAt: now,
              updatedBy: actor,
            });
          };
        }
      };

      if (stores.includes('matrixPlacements')) {
        const mStore = tx.objectStore('matrixPlacements');
        const mReq = mStore.getAll();
        mReq.onsuccess = () => {
          const treeNodes = ((mReq.result || []) as MatrixPlacementNode[]).filter(
            (n) => (n.treeId || 'main') === record.id
          );

          // Shrink protection: block reducing width or depth below existing placed members
          let maxOccupiedSlot = 0;
          let maxOccupiedDepth = 0;
          const nodeMap = new Map(treeNodes.map((n) => [n.customerId, n]));
          for (const n of treeNodes) {
            if (n.depth > maxOccupiedDepth) maxOccupiedDepth = n.depth;
            if (n.parentCustomerId !== null) {
              const slot = n.positionIndex || 1;
              if (slot > maxOccupiedSlot) maxOccupiedSlot = slot;
            }
            if ((n.childCustomerIds || []).length > pos) {
              txError = `Cannot reduce positions per parent to ${pos}: member ${n.customerSerial} already has ${(n.childCustomerIds || []).length} direct children. Relocate members first.`;
              tx.abort();
              return;
            }
          }

          if (pos < maxOccupiedSlot) {
            txError = `Cannot reduce positions per parent to ${pos}: existing placed member(s) occupy slot #${maxOccupiedSlot}. Relocate affected members first.`;
            tx.abort();
            return;
          }
          if (depth < maxOccupiedDepth) {
            txError = `Cannot reduce maximum tree depth to ${depth}: placed member(s) already exist at Level ${maxOccupiedDepth}. Relocate deeper members first.`;
            tx.abort();
            return;
          }

          // Recalculate branchPath & rootBranchLabel safely when branchLabelStyle or config is saved
          const formatSlotLabel = (idx: number) =>
            record.branchLabelStyle === 'alphabetical'
              ? String.fromCharCode(64 + idx)
              : String(idx);

          const root =
            (record.headCustomerId ? nodeMap.get(record.headCustomerId) : undefined) ||
            treeNodes.find((n) => n.parentCustomerId === null) ||
            treeNodes[0];

          if (root) {
            const visit = (node: MatrixPlacementNode, parent: MatrixPlacementNode | null, slot: number) => {
              const branchPath = !parent
                ? 'ROOT'
                : parent.branchPath && parent.branchPath !== 'ROOT'
                ? `${parent.branchPath}.${formatSlotLabel(slot)}`
                : `B${formatSlotLabel(slot)}`;
              const rootBranchLabel = !parent
                ? 'Head'
                : parent.depth === 0
                ? `Branch ${formatSlotLabel(slot)}`
                : parent.rootBranchLabel || `Branch ${branchPath.split('.')[0].replace(/^B/, '')}`;

              const updatedNode: MatrixPlacementNode = {
                ...node,
                branchPath,
                rootBranchLabel,
                updatedAt: now,
                updatedBy: actor,
              };
              nodeMap.set(node.customerId, updatedNode);
              mStore.put(updatedNode);

              (node.childCustomerIds || []).forEach((cid, idx) => {
                const ch = nodeMap.get(cid);
                if (ch) {
                  visit(ch, updatedNode, ch.positionIndex || idx + 1);
                }
              });
            };
            visit(root, null, 1);
          }

          persistConfigAndLabels();
        };
      } else {
        persistConfigAndLabels();
      }

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, tree: record });
        }
      };
      tx.onerror = () => resolve({ success: false, error: txError || tx.error?.message || 'Failed to save matrix structure.' });
      tx.onabort = () => resolve({ success: false, error: txError || tx.error?.message || 'Failed to save matrix structure.' });
    });
  }

  async reassignTreeHead(params: {
    treeId?: string;
    newHeadCustomerId: string;
    reason: string;
    actor?: string;
    authorizationConfirmed: boolean;
  }): Promise<{ success: boolean; headNode?: MatrixPlacementNode; error?: string }> {
    if (!params.authorizationConfirmed) {
      return { success: false, error: 'Explicit Admin authorization confirmation is required to assign or reassign the Tree Head.' };
    }
    if (!params.reason || !params.reason.trim()) {
      return { success: false, error: 'Audit reason is required when reassigning Tree Head.' };
    }

    const targetTreeId = params.treeId || 'main';
    const actor = params.actor || 'Admin';
    const db = await this.getDb();

    return new Promise((resolve) => {
      const stores = ['customers', 'matrixPlacements', 'matrixTrees', 'matrixPlacementHistory', 'accountingAuditLogs'].filter(
        (s) => db.objectStoreNames.contains(s)
      );
      const tx = db.transaction(stores, 'readwrite');
      const custStore = tx.objectStore('customers');
      const matrixStore = tx.objectStore('matrixPlacements');
      const treeStore = stores.includes('matrixTrees') ? tx.objectStore('matrixTrees') : null;
      const histStore = stores.includes('matrixPlacementHistory') ? tx.objectStore('matrixPlacementHistory') : null;
      const auditStore = tx.objectStore('accountingAuditLogs');

      let resultHead: MatrixPlacementNode | undefined;
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) resolve({ success: false, error: txError });
        else {
          notifyDbUpdated('accounting');
          resolve({ success: true, headNode: resultHead });
        }
      };
      tx.onerror = () => resolve({ success: false, error: txError || tx.error?.message || 'Tree head reassignment failed.' });
      tx.onabort = () => resolve({ success: false, error: txError || tx.error?.message || 'Tree head reassignment aborted.' });

      custStore.get(params.newHeadCustomerId).onsuccess = (ev: any) => {
        const newHeadCust = ev.target?.result as WholesaleCustomer | undefined;
        if (!newHeadCust) {
          txError = 'Selected member does not exist.';
          tx.abort();
          return;
        }
        if (newHeadCust.isArchived || newHeadCust.approvalStatus === 'rejected' || newHeadCust.status !== 'active') {
          txError = `Member ${newHeadCust.serialNumber} is not active/approved.`;
          tx.abort();
          return;
        }

        const withTreeCfg = (treeCfg: MatrixTreeConfig) => {
          if (!treeCfg.eligibleCategories.includes(newHeadCust.category)) {
            txError = `Only ${treeCfg.eligibleCategories.join('/')} Package members can hold Head position in "${treeCfg.treeName}".`;
            tx.abort();
            return;
          }

          matrixStore.getAll().onsuccess = (mEv: any) => {
            const allNodes = (mEv.target?.result || []) as MatrixPlacementNode[];
            const treeNodes = allNodes.filter((n) => (n.treeId || 'main') === targetTreeId);
            const now = new Date().toISOString();
            const formatSlotLabel = (idx: number) =>
              treeCfg.branchLabelStyle === 'alphabetical' ? String.fromCharCode(64 + idx) : String(idx);

            // Empty tree -> set directly as root
            if (treeNodes.length === 0) {
              const nodeId = targetTreeId === 'main' ? newHeadCust.id : `${targetTreeId}::${newHeadCust.id}`;
              const nextPos = allNodes.length > 0 ? Math.max(...allNodes.map((n) => n.positionNumber || 0)) + 1 : 1;
              resultHead = {
                id: nodeId,
                treeId: targetTreeId,
                customerId: newHeadCust.id,
                customerSerial: newHeadCust.serialNumber,
                customerName: newHeadCust.name,
                customerCategory: newHeadCust.category,
                positionNumber: nextPos,
                positionIndex: 1,
                parentCustomerId: null,
                sponsorCustomerId: null,
                childCustomerIds: [],
                depth: 0,
                branchPath: 'ROOT',
                rootBranchLabel: 'Head',
                isEligible: true,
                placedAt: now,
                updatedAt: now,
                updatedBy: actor,
              };
              matrixStore.put(resultHead);
              if (treeStore) {
                treeStore.put({ ...treeCfg, headCustomerId: newHeadCust.id, updatedAt: now, updatedBy: actor });
              }
              if (histStore) {
                histStore.put({
                  id: `mph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  treeId: targetTreeId,
                  customerId: newHeadCust.id,
                  customerSerial: newHeadCust.serialNumber,
                  customerName: newHeadCust.name,
                  action: 'SET_TREE_HEAD',
                  previousParentCustomerId: null,
                  newParentCustomerId: null,
                  previousSponsorCustomerId: null,
                  newSponsorCustomerId: null,
                  previousPositionIndex: null,
                  newPositionIndex: 1,
                  previousLevel: null,
                  newLevel: 0,
                  previousBranchPath: null,
                  newBranchPath: 'ROOT',
                  reason: params.reason.trim(),
                  performedBy: actor,
                  authorizedBy: actor,
                  timestamp: now,
                } satisfies MatrixPlacementHistoryRecord);
              }
              auditStore.put({
                id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                timestamp: now,
                action: 'MATRIX_STRUCTURE_UPDATED',
                actor,
                entityId: newHeadCust.id,
                details: `Assigned ${newHeadCust.serialNumber} (${newHeadCust.name}) as Tree Head of "${treeCfg.treeName}". Reason: ${params.reason.trim()}`,
              } satisfies AccountingAuditLogRecord);
              return;
            }

            const nodeMap = new Map(treeNodes.map((n) => [n.customerId, n]));
            const currentHead =
              (treeCfg.headCustomerId ? nodeMap.get(treeCfg.headCustomerId) : undefined) ||
              treeNodes.find((n) => n.parentCustomerId === null) ||
              treeNodes[0];

            if (currentHead.customerId === newHeadCust.id) {
              txError = `${newHeadCust.serialNumber} is already the Tree Head of this matrix.`;
              tx.abort();
              return;
            }

            const existingTarget = nodeMap.get(newHeadCust.id);
            if (existingTarget) {
              // Swap currentHead and existingTarget cleanly in topology (no orphaned branches, preserves children slots/depths)
              const headChildren = [...(currentHead.childCustomerIds || [])];
              const targetChildren = [...(existingTarget.childCustomerIds || [])];
              const targetOldParentId = existingTarget.parentCustomerId;
              const targetOldPosIdx = existingTarget.positionIndex || 1;
              const targetOldDepth = existingTarget.depth;
              const targetOldBranch = existingTarget.branchPath || 'ROOT';
              const targetOldRootLabel = existingTarget.rootBranchLabel || 'Head';

              const newHeadChildren = headChildren.map((cid) =>
                cid === existingTarget.customerId ? currentHead.customerId : cid
              );
              const newDemotedChildren = targetChildren.map((cid) =>
                cid === currentHead.customerId ? existingTarget.customerId : cid
              );

              const promotedNode: MatrixPlacementNode = {
                ...existingTarget,
                parentCustomerId: null,
                parentSerial: undefined,
                parentName: undefined,
                positionIndex: 1,
                depth: 0,
                branchPath: 'ROOT',
                rootBranchLabel: 'Head',
                childCustomerIds: newHeadChildren,
                updatedAt: now,
                updatedBy: actor,
              };

              const demotedParentId =
                targetOldParentId === currentHead.customerId ? existingTarget.customerId : targetOldParentId;
              const demotedParentNode =
                demotedParentId === existingTarget.customerId
                  ? promotedNode
                  : demotedParentId
                  ? nodeMap.get(demotedParentId)
                  : undefined;

              const demotedNode: MatrixPlacementNode = {
                ...currentHead,
                parentCustomerId: demotedParentId,
                parentSerial: demotedParentNode?.customerSerial,
                parentName: demotedParentNode?.customerName,
                positionIndex: targetOldPosIdx,
                depth: targetOldDepth,
                branchPath: targetOldBranch,
                rootBranchLabel: targetOldRootLabel,
                childCustomerIds: newDemotedChildren,
                updatedAt: now,
                updatedBy: actor,
              };

              nodeMap.set(promotedNode.customerId, promotedNode);
              nodeMap.set(demotedNode.customerId, demotedNode);
              matrixStore.put(promotedNode);
              matrixStore.put(demotedNode);

              // Update direct children's parent metadata pointing to swapped nodes
              for (const cid of newHeadChildren) {
                if (cid === demotedNode.customerId) continue;
                const ch = nodeMap.get(cid);
                if (ch) {
                  const upd = {
                    ...ch,
                    parentCustomerId: promotedNode.customerId,
                    parentSerial: promotedNode.customerSerial,
                    parentName: promotedNode.customerName,
                    updatedAt: now,
                    updatedBy: actor,
                  };
                  nodeMap.set(cid, upd);
                  matrixStore.put(upd);
                }
              }
              for (const cid of newDemotedChildren) {
                if (cid === promotedNode.customerId) continue;
                const ch = nodeMap.get(cid);
                if (ch) {
                  const upd = {
                    ...ch,
                    parentCustomerId: demotedNode.customerId,
                    parentSerial: demotedNode.customerSerial,
                    parentName: demotedNode.customerName,
                    updatedAt: now,
                    updatedBy: actor,
                  };
                  nodeMap.set(cid, upd);
                  matrixStore.put(upd);
                }
              }
              if (demotedParentId && demotedParentId !== promotedNode.customerId) {
                const dp = nodeMap.get(demotedParentId);
                if (dp) {
                  const updDp: MatrixPlacementNode = {
                    ...dp,
                    childCustomerIds: (dp.childCustomerIds || []).map((cid) =>
                      cid === promotedNode.customerId ? demotedNode.customerId : cid
                    ),
                    updatedAt: now,
                    updatedBy: actor,
                  };
                  nodeMap.set(dp.customerId, updDp);
                  matrixStore.put(updDp);
                }
              }

              resultHead = promotedNode;
            } else {
              // Insert new unplaced head above currentHead (shift all existing nodes +1 depth if maxDepth allows)
              const maxCurDepth = treeNodes.reduce((m, n) => Math.max(m, n.depth), 0);
              if (maxCurDepth + 1 > treeCfg.maxDepth) {
                txError = `Cannot insert new Head above existing tree: depth would reach ${maxCurDepth + 1}, exceeding configured maxDepth (${treeCfg.maxDepth}).`;
                tx.abort();
                return;
              }
              const nodeId = targetTreeId === 'main' ? newHeadCust.id : `${targetTreeId}::${newHeadCust.id}`;
              const nextPos = allNodes.length > 0 ? Math.max(...allNodes.map((n) => n.positionNumber || 0)) + 1 : 1;
              const promotedNode: MatrixPlacementNode = {
                id: nodeId,
                treeId: targetTreeId,
                customerId: newHeadCust.id,
                customerSerial: newHeadCust.serialNumber,
                customerName: newHeadCust.name,
                customerCategory: newHeadCust.category,
                positionNumber: nextPos,
                positionIndex: 1,
                parentCustomerId: null,
                sponsorCustomerId: null,
                childCustomerIds: [currentHead.customerId],
                depth: 0,
                branchPath: 'ROOT',
                rootBranchLabel: 'Head',
                isEligible: true,
                placedAt: now,
                updatedAt: now,
                updatedBy: actor,
              };
              const shiftedOldHead: MatrixPlacementNode = {
                ...currentHead,
                parentCustomerId: promotedNode.customerId,
                parentSerial: promotedNode.customerSerial,
                parentName: promotedNode.customerName,
                positionIndex: 1,
                depth: 1,
                branchPath: `B${formatSlotLabel(1)}`,
                rootBranchLabel: `Branch ${formatSlotLabel(1)}`,
                updatedAt: now,
                updatedBy: actor,
              };
              nodeMap.set(promotedNode.customerId, promotedNode);
              nodeMap.set(shiftedOldHead.customerId, shiftedOldHead);
              matrixStore.put(promotedNode);
              matrixStore.put(shiftedOldHead);

              const cascade = (parent: MatrixPlacementNode) => {
                (parent.childCustomerIds || []).forEach((cid, idx) => {
                  const ch = nodeMap.get(cid);
                  if (!ch) return;
                  const sLabel = formatSlotLabel(ch.positionIndex || idx + 1);
                  const bp = parent.branchPath && parent.branchPath !== 'ROOT' ? `${parent.branchPath}.${sLabel}` : `B${sLabel}`;
                  const upd: MatrixPlacementNode = {
                    ...ch,
                    depth: parent.depth + 1,
                    branchPath: bp,
                    rootBranchLabel: parent.depth === 0 ? `Branch ${sLabel}` : parent.rootBranchLabel,
                    updatedAt: now,
                    updatedBy: actor,
                  };
                  nodeMap.set(cid, upd);
                  matrixStore.put(upd);
                  cascade(upd);
                });
              };
              cascade(shiftedOldHead);
              resultHead = promotedNode;
            }

            if (treeStore) {
              treeStore.put({ ...treeCfg, headCustomerId: newHeadCust.id, updatedAt: now, updatedBy: actor });
            }
            if (histStore && resultHead) {
              histStore.put({
                id: `mph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                treeId: targetTreeId,
                customerId: resultHead.customerId,
                customerSerial: resultHead.customerSerial,
                customerName: resultHead.customerName,
                action: 'SET_TREE_HEAD',
                previousParentCustomerId: existingTarget ? existingTarget.parentCustomerId : null,
                newParentCustomerId: null,
                previousSponsorCustomerId: existingTarget ? existingTarget.sponsorCustomerId || null : null,
                newSponsorCustomerId: resultHead.sponsorCustomerId || null,
                previousPositionIndex: existingTarget ? existingTarget.positionIndex || null : null,
                newPositionIndex: 1,
                previousLevel: existingTarget ? existingTarget.depth : null,
                newLevel: 0,
                previousBranchPath: existingTarget ? existingTarget.branchPath || null : null,
                newBranchPath: 'ROOT',
                reason: params.reason.trim(),
                performedBy: actor,
                authorizedBy: actor,
                timestamp: now,
              } satisfies MatrixPlacementHistoryRecord);
            }
            auditStore.put({
              id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              timestamp: now,
              action: 'MATRIX_STRUCTURE_UPDATED',
              actor,
              entityId: newHeadCust.id,
              details: `Reassigned Tree Head of "${treeCfg.treeName}" from ${currentHead.customerSerial} to ${newHeadCust.serialNumber} (${newHeadCust.name}). Reason: ${params.reason.trim()}`,
            } satisfies AccountingAuditLogRecord);
          };
        };

        if (!treeStore) {
          withTreeCfg(this.getDefaultMatrixTreeConfig(targetTreeId));
        } else {
          treeStore.get(targetTreeId).onsuccess = (tEv: any) =>
            withTreeCfg(tEv.target?.result || this.getDefaultMatrixTreeConfig(targetTreeId));
        }
      };
    });
  }

  async getAllMatrixPlacementHistory(): Promise<MatrixPlacementHistoryRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('matrixPlacementHistory')) return [];
    return new Promise((resolve) => {
      const tx = db.transaction('matrixPlacementHistory', 'readonly');
      const req = tx.objectStore('matrixPlacementHistory').getAll();
      req.onsuccess = () =>
        resolve(
          ((req.result || []) as MatrixPlacementHistoryRecord[]).sort((a, b) =>
            b.timestamp.localeCompare(a.timestamp)
          )
        );
      req.onerror = () => resolve([]);
    });
  }

  async placeMemberInMatrixAdvanced(params: {
    treeId?: string;
    customerId: string;
    sponsorCustomerId?: string | null;
    parentCustomerId?: string | null;
    positionIndex?: number | null;
    placementMode?: 'manual' | 'automatic_bfs';
    isTreeHead?: boolean;
    actor?: string;
    reason?: string;
  }): Promise<{ success: boolean; placement?: MatrixPlacementNode; error?: string }> {
    const targetTreeId = params.treeId || 'main';
    const actor = params.actor || 'Admin';
    const db = await this.getDb();

    return new Promise((resolve) => {
      const stores = [
        'customers',
        'matrixPlacements',
        'accountingSettings',
        'accountingAuditLogs',
        'matrixTrees',
        'matrixPlacementHistory',
      ].filter((s) => db.objectStoreNames.contains(s));

      const tx = db.transaction(stores, 'readwrite');
      const custStore = tx.objectStore('customers');
      const matrixStore = tx.objectStore('matrixPlacements');
      const settingsStore = tx.objectStore('accountingSettings');
      const auditStore = tx.objectStore('accountingAuditLogs');
      const treeStore = stores.includes('matrixTrees') ? tx.objectStore('matrixTrees') : null;
      const histStore = stores.includes('matrixPlacementHistory') ? tx.objectStore('matrixPlacementHistory') : null;

      let placedNode: MatrixPlacementNode | undefined;
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, placement: placedNode });
        }
      };
      tx.onerror = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Matrix placement failed.' });
      };
      tx.onabort = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Matrix placement aborted.' });
      };

      const custReq = custStore.getAll();
      custReq.onsuccess = () => {
        const allCustomers = (custReq.result || []) as WholesaleCustomer[];
        const custMap = new Map(allCustomers.map((c) => [c.id, c]));
        const customer = custMap.get(params.customerId);
        if (!customer) {
          txError = 'Member record not found in customer directory.';
          tx.abort();
          return;
        }

        const getTreeCfg = (cb: (treeCfg: MatrixTreeConfig, accCfg: AccountingSettings) => void) => {
          const settingsReq = settingsStore.get('main');
          settingsReq.onsuccess = () => {
            const accCfg: AccountingSettings = settingsReq.result || this.getDefaultAccountingSettings();
            if (treeStore) {
              const tReq = treeStore.get(targetTreeId);
              tReq.onsuccess = () => {
                const treeCfg: MatrixTreeConfig = tReq.result || {
                  ...this.getDefaultMatrixTreeConfig(targetTreeId),
                  positionsPerParent: accCfg.matrixMaxDirectPositions || 4,
                };
                cb(treeCfg, accCfg);
              };
            } else {
              cb(
                {
                  ...this.getDefaultMatrixTreeConfig(targetTreeId),
                  positionsPerParent: accCfg.matrixMaxDirectPositions || 4,
                },
                accCfg
              );
            }
          };
        };

        getTreeCfg((treeCfg) => {
          const allMatrixReq = matrixStore.getAll();
          allMatrixReq.onsuccess = () => {
            const allPlacements = (allMatrixReq.result || []) as MatrixPlacementNode[];
            const treeNodes = allPlacements.filter((n) => (n.treeId || 'main') === targetTreeId);

            if (
              treeCfg.requireActiveApprovedMember &&
              (customer.isArchived || customer.approvalStatus === 'rejected' || customer.status !== 'active')
            ) {
              txError = `Member ${customer.serialNumber} (${customer.name}) is not active/approved and cannot be placed in the matrix.`;
              tx.abort();
              return;
            }
            if (!treeCfg.eligibleCategories.includes(customer.category)) {
              txError = `Only ${treeCfg.eligibleCategories.join('/')} Package members can enter ${treeCfg.treeName} (selected member is Tier ${customer.category}).`;
              tx.abort();
              return;
            }

            if (treeNodes.some((n) => n.customerId === customer.id)) {
              txError = `Duplicate placement blocked: Member ${customer.serialNumber} is already placed in this tree.`;
              tx.abort();
              return;
            }

            if (params.sponsorCustomerId) {
              const spCust = custMap.get(params.sponsorCustomerId);
              if (!spCust) {
                txError = 'Selected sponsor record does not exist.';
                tx.abort();
                return;
              }
              if (
                treeCfg.sponsorMustBeActive &&
                (spCust.isArchived || spCust.approvalStatus === 'rejected' || spCust.status !== 'active')
              ) {
                txError = `Sponsor ${spCust.serialNumber} is not active.`;
                tx.abort();
                return;
              }
            }

            const maxDirect = Math.max(1, treeCfg.positionsPerParent || 4);
            const sortedNodes = [...treeNodes].sort((a, b) => a.positionNumber - b.positionNumber);
            const nextGlobalPos = allPlacements.length > 0
              ? Math.max(...allPlacements.map((n) => n.positionNumber || 0)) + 1
              : 1;
            const now = new Date().toISOString();
            const sponsorCust = params.sponsorCustomerId ? custMap.get(params.sponsorCustomerId) : undefined;
            const nodeId = targetTreeId === 'main' ? customer.id : `${targetTreeId}::${customer.id}`;

            const formatSlotLabel = (idx: number) =>
              treeCfg.branchLabelStyle === 'alphabetical'
                ? String.fromCharCode(64 + idx)
                : String(idx);

            // Empty tree -> becomes Head/Root (depth 0)
            if (sortedNodes.length === 0 || params.isTreeHead) {
              if (sortedNodes.length > 0 && params.isTreeHead) {
                txError = `Tree already has a Head (${sortedNodes[0].customerSerial}). Use "Set Tree Head" or "Edit Placement" on an existing tree instead.`;
                tx.abort();
                return;
              }

              placedNode = {
                id: nodeId,
                treeId: targetTreeId,
                customerId: customer.id,
                customerSerial: customer.serialNumber,
                customerName: customer.name,
                customerCategory: customer.category,
                positionNumber: nextGlobalPos,
                positionIndex: 1,
                parentCustomerId: null,
                sponsorCustomerId: params.sponsorCustomerId || null,
                sponsorSerial: sponsorCust?.serialNumber,
                sponsorName: sponsorCust?.name,
                childCustomerIds: [],
                depth: 0,
                branchPath: 'ROOT',
                rootBranchLabel: 'Head',
                isEligible: !customer.isArchived && customer.status === 'active' && customer.approvalStatus !== 'rejected',
                placedAt: now,
                updatedAt: now,
                updatedBy: actor,
              };
              matrixStore.put(placedNode);
              if (treeStore) {
                treeStore.put({ ...treeCfg, headCustomerId: customer.id, updatedAt: now, updatedBy: actor });
              }
            } else {
              const nodeMap = new Map(sortedNodes.map((n) => [n.customerId, n]));
              let targetParent: MatrixPlacementNode | null = null;
              let chosenSlotIndex: number | null = null;

              const modeToUse =
                params.placementMode ||
                (params.parentCustomerId ? 'manual' : treeCfg.placementMode === 'automatic_bfs' ? 'automatic_bfs' : 'manual');

              if (params.parentCustomerId) {
                if (params.parentCustomerId === customer.id) {
                  txError = 'Circular placement blocked: A member cannot be their own placement parent.';
                  tx.abort();
                  return;
                }
                targetParent = nodeMap.get(params.parentCustomerId) || null;
                if (!targetParent) {
                  txError = 'Selected placement parent is not in this tree.';
                  tx.abort();
                  return;
                }
                if (targetParent.depth + 1 > treeCfg.maxDepth) {
                  txError = `Maximum tree depth (${treeCfg.maxDepth} levels) reached under ${targetParent.customerSerial}.`;
                  tx.abort();
                  return;
                }

                const existingChildren = (targetParent.childCustomerIds || [])
                  .map((cid) => nodeMap.get(cid))
                  .filter((x): x is MatrixPlacementNode => Boolean(x));

                const occupiedSlots = new Set<number>();
                existingChildren.forEach((child, idx) => {
                  const s = child.positionIndex && child.positionIndex >= 1 ? child.positionIndex : idx + 1;
                  occupiedSlots.add(s);
                });

                if (params.positionIndex && params.positionIndex >= 1) {
                  if (params.positionIndex > maxDirect) {
                    txError = `Position #${params.positionIndex} exceeds configured positions per parent (${maxDirect}).`;
                    tx.abort();
                    return;
                  }
                  if (occupiedSlots.has(params.positionIndex)) {
                    txError = `Position #${params.positionIndex} under ${targetParent.customerSerial} is already occupied. Choose an empty slot.`;
                    tx.abort();
                    return;
                  }
                  chosenSlotIndex = params.positionIndex;
                } else {
                  for (let slot = 1; slot <= maxDirect; slot++) {
                    if (!occupiedSlots.has(slot)) {
                      chosenSlotIndex = slot;
                      break;
                    }
                  }
                  if (!chosenSlotIndex) {
                    txError = `All ${maxDirect} positions under ${targetParent.customerSerial} are occupied.`;
                    tx.abort();
                    return;
                  }
                }
              } else if (modeToUse === 'automatic_bfs' || treeCfg.allowAutoSpillover) {
                const root =
                  (treeCfg.headCustomerId ? nodeMap.get(treeCfg.headCustomerId) : undefined) ||
                  sortedNodes.find((n) => n.parentCustomerId === null) ||
                  sortedNodes[0];
                const queue: MatrixPlacementNode[] = [root];
                const visited = new Set<string>([root.customerId]);

                while (queue.length > 0) {
                  const curr = queue.shift()!;
                  if (curr.depth + 1 <= treeCfg.maxDepth) {
                    const currChildren = (curr.childCustomerIds || [])
                      .map((cid) => nodeMap.get(cid))
                      .filter((x): x is MatrixPlacementNode => Boolean(x));
                    const occupied = new Set<number>();
                    currChildren.forEach((ch, idx) => occupied.add(ch.positionIndex || idx + 1));
                    for (let slot = 1; slot <= maxDirect; slot++) {
                      if (!occupied.has(slot)) {
                        targetParent = curr;
                        chosenSlotIndex = slot;
                        break;
                      }
                    }
                    if (targetParent) break;
                  }
                  for (const cid of curr.childCustomerIds || []) {
                    const child = nodeMap.get(cid);
                    if (child && !visited.has(child.customerId)) {
                      visited.add(child.customerId);
                      queue.push(child);
                    }
                  }
                }
                if (!targetParent || !chosenSlotIndex) {
                  txError = `No empty positions available within configured ${treeCfg.maxDepth} levels (${maxDirect} wide).`;
                  tx.abort();
                  return;
                }
              } else {
                txError = 'Manual placement is active: Select a placement parent and empty position.';
                tx.abort();
                return;
              }

              const slotCode = formatSlotLabel(chosenSlotIndex);
              const parentPath = targetParent.branchPath && targetParent.branchPath !== 'ROOT' ? targetParent.branchPath : '';
              const branchPath = parentPath ? `${parentPath}.${slotCode}` : `B${slotCode}`;
              const rootBranchLabel =
                targetParent.depth === 0
                  ? `Branch ${slotCode}`
                  : targetParent.rootBranchLabel || `Branch ${branchPath.split('.')[0].replace(/^B/, '')}`;

              placedNode = {
                id: nodeId,
                treeId: targetTreeId,
                customerId: customer.id,
                customerSerial: customer.serialNumber,
                customerName: customer.name,
                customerCategory: customer.category,
                positionNumber: nextGlobalPos,
                positionIndex: chosenSlotIndex,
                parentCustomerId: targetParent.customerId,
                parentSerial: targetParent.customerSerial,
                parentName: targetParent.customerName,
                sponsorCustomerId: params.sponsorCustomerId ?? null,
                sponsorSerial: sponsorCust?.serialNumber,
                sponsorName: sponsorCust?.name,
                childCustomerIds: [],
                depth: targetParent.depth + 1,
                branchPath,
                rootBranchLabel,
                isEligible: !customer.isArchived && customer.status === 'active' && customer.approvalStatus !== 'rejected',
                placedAt: now,
                updatedAt: now,
                updatedBy: actor,
              };

              const updatedChildIds = [...(targetParent.childCustomerIds || []), customer.id];
              updatedChildIds.sort((aId, bId) => {
                const pa = aId === customer.id ? chosenSlotIndex! : nodeMap.get(aId)?.positionIndex || 99;
                const pb = bId === customer.id ? chosenSlotIndex! : nodeMap.get(bId)?.positionIndex || 99;
                return pa - pb;
              });

              const updatedParent: MatrixPlacementNode = {
                ...targetParent,
                childCustomerIds: updatedChildIds,
                updatedAt: now,
                updatedBy: actor,
              };

              matrixStore.put(updatedParent);
              matrixStore.put(placedNode);
            }

            if (histStore && placedNode) {
              histStore.put({
                id: `mph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                treeId: targetTreeId,
                customerId: placedNode.customerId,
                customerSerial: placedNode.customerSerial,
                customerName: placedNode.customerName,
                action: placedNode.parentCustomerId === null ? 'SET_TREE_HEAD' : 'INITIAL_PLACEMENT',
                previousParentCustomerId: null,
                newParentCustomerId: placedNode.parentCustomerId,
                previousSponsorCustomerId: null,
                newSponsorCustomerId: placedNode.sponsorCustomerId || null,
                previousPositionIndex: null,
                newPositionIndex: placedNode.positionIndex || null,
                previousLevel: null,
                newLevel: placedNode.depth,
                previousBranchPath: null,
                newBranchPath: placedNode.branchPath || null,
                reason: params.reason || 'Placed in Matrix Tree',
                performedBy: actor,
                authorizedBy: actor,
                timestamp: now,
              } satisfies MatrixPlacementHistoryRecord);
            }

            if (placedNode) {
              auditStore.put({
                id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                timestamp: now,
                action: 'MATRIX_PLACED',
                actor,
                entityId: placedNode.customerId,
                details: `Placed ${customer.serialNumber} (${customer.name}) at Level ${placedNode.depth}, Position #${placedNode.positionIndex || 1} (${placedNode.branchPath}), Parent: ${
                  placedNode.parentSerial || 'TREE HEAD'
                }, Sponsor: ${placedNode.sponsorSerial || 'None'}.`,
              } satisfies AccountingAuditLogRecord);
            }
          };
        });
      };
    });
  }

  async moveMemberPlacement(params: {
    treeId?: string;
    customerId: string;
    newParentCustomerId: string | null;
    newPositionIndex: number;
    newSponsorCustomerId?: string | null;
    reason: string;
    actor: string;
    authorizationConfirmed: boolean;
  }): Promise<{ success: boolean; placement?: MatrixPlacementNode; error?: string }> {
    if (!params.authorizationConfirmed) {
      return { success: false, error: 'Explicit Admin authorization confirmation is required to edit placement.' };
    }
    if (!params.reason || !params.reason.trim()) {
      return { success: false, error: 'Audit reason is required when modifying member placement.' };
    }

    const targetTreeId = params.treeId || 'main';
    const db = await this.getDb();

    return new Promise((resolve) => {
      const stores = ['matrixPlacements', 'matrixTrees', 'matrixPlacementHistory', 'accountingAuditLogs', 'customers']
        .filter((s) => db.objectStoreNames.contains(s));
      const tx = db.transaction(stores, 'readwrite');
      const matrixStore = tx.objectStore('matrixPlacements');
      const treeStore = stores.includes('matrixTrees') ? tx.objectStore('matrixTrees') : null;
      const histStore = stores.includes('matrixPlacementHistory') ? tx.objectStore('matrixPlacementHistory') : null;
      const auditStore = tx.objectStore('accountingAuditLogs');
      const custStore = tx.objectStore('customers');

      let updatedTarget: MatrixPlacementNode | undefined;
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) resolve({ success: false, error: txError });
        else {
          notifyDbUpdated('accounting');
          resolve({ success: true, placement: updatedTarget });
        }
      };
      tx.onerror = () => resolve({ success: false, error: txError || tx.error?.message || 'Placement move failed.' });
      tx.onabort = () => resolve({ success: false, error: txError || tx.error?.message || 'Placement move aborted.' });

      const allCustReq = custStore.getAll();
      allCustReq.onsuccess = () => {
        const custMap = new Map(((allCustReq.result || []) as WholesaleCustomer[]).map((c) => [c.id, c]));
        const allMatrixReq = matrixStore.getAll();
        allMatrixReq.onsuccess = () => {
          const allNodes = (allMatrixReq.result || []) as MatrixPlacementNode[];
          const treeNodes = allNodes.filter((n) => (n.treeId || 'main') === targetTreeId);
          const nodeMap = new Map(treeNodes.map((n) => [n.customerId, n]));

          const getCfg = (cb: (cfg: MatrixTreeConfig) => void) => {
            if (!treeStore) {
              cb(this.getDefaultMatrixTreeConfig(targetTreeId));
              return;
            }
            const tReq = treeStore.get(targetTreeId);
            tReq.onsuccess = () => cb(tReq.result || this.getDefaultMatrixTreeConfig(targetTreeId));
          };

          getCfg((treeCfg) => {
            const targetNode = nodeMap.get(params.customerId);
            if (!targetNode) {
              txError = 'Member is not currently placed in the selected tree.';
              tx.abort();
              return;
            }

            if (params.newParentCustomerId === params.customerId) {
              txError = 'Circular placement blocked: A member cannot be placed under themselves.';
              tx.abort();
              return;
            }

            // Collect descendants of targetNode to block circular attachment
            const descendants = new Set<string>();
            const dfs = (cid: string) => {
              const n = nodeMap.get(cid);
              if (!n) return;
              for (const childId of n.childCustomerIds || []) {
                if (!descendants.has(childId)) {
                  descendants.add(childId);
                  dfs(childId);
                }
              }
            };
            dfs(targetNode.customerId);

            if (params.newParentCustomerId && descendants.has(params.newParentCustomerId)) {
              txError = `Circular relationship blocked: Target parent is already a downline descendant of ${targetNode.customerSerial}.`;
              tx.abort();
              return;
            }

            const newParent = params.newParentCustomerId ? nodeMap.get(params.newParentCustomerId) || null : null;
            if (params.newParentCustomerId && !newParent) {
              txError = 'Selected new parent node not found in this tree.';
              tx.abort();
              return;
            }
            if (!params.newParentCustomerId && targetNode.parentCustomerId !== null) {
              const existingRoot = treeNodes.find((n) => n.parentCustomerId === null);
              if (existingRoot && existingRoot.customerId !== targetNode.customerId) {
                txError = `Tree already has root head ${existingRoot.customerSerial}. Specify a valid placement parent.`;
                tx.abort();
                return;
              }
            }

            const maxDirect = Math.max(1, treeCfg.positionsPerParent || 4);
            const slotIdx = Math.floor(Number(params.newPositionIndex || 1));
            if (newParent) {
              if (slotIdx < 1 || slotIdx > maxDirect) {
                txError = `Invalid position #${slotIdx}: Tree supports positions 1 to ${maxDirect}.`;
                tx.abort();
                return;
              }
              const occupiedByOther = (newParent.childCustomerIds || [])
                .map((cid) => nodeMap.get(cid))
                .filter((x): x is MatrixPlacementNode => Boolean(x && x.customerId !== targetNode.customerId))
                .some((ch, idx) => (ch.positionIndex || idx + 1) === slotIdx);

              if (occupiedByOther) {
                txError = `Occupied slot blocked: Position #${slotIdx} under ${newParent.customerSerial} is already occupied.`;
                tx.abort();
                return;
              }
            }

            const now = new Date().toISOString();
            const prevParentId = targetNode.parentCustomerId;
            const prevSponsorId = targetNode.sponsorCustomerId || null;
            const prevPosIdx = targetNode.positionIndex || null;
            const prevDepth = targetNode.depth;
            const prevBranch = targetNode.branchPath || null;

            // Detach from old parent if parent changed
            if (prevParentId && prevParentId !== params.newParentCustomerId) {
              const oldParent = nodeMap.get(prevParentId);
              if (oldParent) {
                const updatedOld: MatrixPlacementNode = {
                  ...oldParent,
                  childCustomerIds: (oldParent.childCustomerIds || []).filter((id) => id !== targetNode.customerId),
                  updatedAt: now,
                  updatedBy: params.actor,
                };
                nodeMap.set(oldParent.customerId, updatedOld);
                matrixStore.put(updatedOld);
              }
            }

            const sponsorCust =
              params.newSponsorCustomerId !== undefined
                ? params.newSponsorCustomerId
                  ? custMap.get(params.newSponsorCustomerId)
                  : undefined
                : targetNode.sponsorCustomerId
                ? custMap.get(targetNode.sponsorCustomerId)
                : undefined;

            if (params.newSponsorCustomerId) {
              if (params.newSponsorCustomerId === targetNode.customerId) {
                txError = 'A member cannot sponsor themselves.';
                tx.abort();
                return;
              }
              if (!sponsorCust) {
                txError = 'Selected sponsor customer was not found.';
                tx.abort();
                return;
              }
              if (treeCfg.sponsorMustBeActive && (sponsorCust.status !== 'active' || sponsorCust.isArchived)) {
                txError = `Sponsor ${sponsorCust.serialNumber} must be active to be assigned.`;
                tx.abort();
                return;
              }
            }

            const formatSlotLabel = (idx: number) =>
              treeCfg.branchLabelStyle === 'alphabetical' ? String.fromCharCode(64 + idx) : String(idx);

            const computeNodeMeta = (node: MatrixPlacementNode, parent: MatrixPlacementNode | null, slot: number) => {
              if (!parent) {
                return { depth: 0, branchPath: 'ROOT', rootBranchLabel: 'Head' };
              }
              const sLabel = formatSlotLabel(slot);
              const parentPath = parent.branchPath && parent.branchPath !== 'ROOT' ? parent.branchPath : '';
              const branchPath = parentPath ? `${parentPath}.${sLabel}` : `B${sLabel}`;
              const rootBranchLabel =
                parent.depth === 0
                  ? `Branch ${sLabel}`
                  : parent.rootBranchLabel || `Branch ${branchPath.split('.')[0].replace(/^B/, '')}`;
              return { depth: parent.depth + 1, branchPath, rootBranchLabel };
            };

            const computeSubtreeHeight = (nodeId: string, visited = new Set<string>()): number => {
              if (visited.has(nodeId)) return 0;
              visited.add(nodeId);
              const n = nodeMap.get(nodeId);
              if (!n || !n.childCustomerIds || n.childCustomerIds.length === 0) return 0;
              let maxH = 0;
              for (const cid of n.childCustomerIds) {
                if (nodeMap.has(cid)) {
                  maxH = Math.max(maxH, 1 + computeSubtreeHeight(cid, visited));
                }
              }
              return maxH;
            };

            const nextMeta = computeNodeMeta(targetNode, newParent, slotIdx);
            const subtreeHeight = computeSubtreeHeight(targetNode.customerId);
            if (nextMeta.depth + subtreeHeight > treeCfg.maxDepth) {
              txError = `Move exceeds configured max depth (${treeCfg.maxDepth}): subtree reaches level ${nextMeta.depth + subtreeHeight}.`;
              tx.abort();
              return;
            }

            updatedTarget = {
              ...targetNode,
              parentCustomerId: newParent ? newParent.customerId : null,
              parentSerial: newParent?.customerSerial,
              parentName: newParent?.customerName,
              positionIndex: newParent ? slotIdx : 1,
              sponsorCustomerId:
                params.newSponsorCustomerId !== undefined ? params.newSponsorCustomerId : targetNode.sponsorCustomerId,
              sponsorSerial: sponsorCust?.serialNumber,
              sponsorName: sponsorCust?.name,
              depth: nextMeta.depth,
              branchPath: nextMeta.branchPath,
              rootBranchLabel: nextMeta.rootBranchLabel,
              updatedAt: now,
              updatedBy: params.actor,
            };
            nodeMap.set(updatedTarget.customerId, updatedTarget);
            matrixStore.put(updatedTarget);

            if (newParent) {
              const latestNewParent = nodeMap.get(newParent.customerId) || newParent;
              const children = Array.from(new Set([...(latestNewParent.childCustomerIds || []), updatedTarget.customerId]));
              children.sort((aId, bId) => {
                const pa = nodeMap.get(aId)?.positionIndex || 99;
                const pb = nodeMap.get(bId)?.positionIndex || 99;
                return pa - pb;
              });
              const savedParent: MatrixPlacementNode = {
                ...latestNewParent,
                childCustomerIds: children,
                updatedAt: now,
                updatedBy: params.actor,
              };
              nodeMap.set(savedParent.customerId, savedParent);
              matrixStore.put(savedParent);
            }

            // Recursively update descendants' depth & branchPath
            const refreshSubtree = (parentNode: MatrixPlacementNode) => {
              (parentNode.childCustomerIds || []).forEach((cid, idx) => {
                const child = nodeMap.get(cid);
                if (!child) return;
                const childSlot = child.positionIndex || idx + 1;
                const childMeta = computeNodeMeta(child, parentNode, childSlot);
                const updatedChild: MatrixPlacementNode = {
                  ...child,
                  parentSerial: parentNode.customerSerial,
                  parentName: parentNode.customerName,
                  depth: childMeta.depth,
                  branchPath: childMeta.branchPath,
                  rootBranchLabel: childMeta.rootBranchLabel,
                  updatedAt: now,
                  updatedBy: params.actor,
                };
                nodeMap.set(updatedChild.customerId, updatedChild);
                matrixStore.put(updatedChild);
                refreshSubtree(updatedChild);
              });
            };
            refreshSubtree(updatedTarget);

            if (histStore) {
              histStore.put({
                id: `mph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                treeId: targetTreeId,
                customerId: updatedTarget.customerId,
                customerSerial: updatedTarget.customerSerial,
                customerName: updatedTarget.customerName,
                action: 'MOVED_PLACEMENT',
                previousParentCustomerId: prevParentId,
                newParentCustomerId: updatedTarget.parentCustomerId,
                previousSponsorCustomerId: prevSponsorId,
                newSponsorCustomerId: updatedTarget.sponsorCustomerId || null,
                previousPositionIndex: prevPosIdx,
                newPositionIndex: updatedTarget.positionIndex || null,
                previousLevel: prevDepth,
                newLevel: updatedTarget.depth,
                previousBranchPath: prevBranch,
                newBranchPath: updatedTarget.branchPath || null,
                reason: params.reason.trim(),
                performedBy: params.actor,
                authorizedBy: params.actor,
                timestamp: now,
              } satisfies MatrixPlacementHistoryRecord);
            }

            auditStore.put({
              id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              timestamp: now,
              action: 'MATRIX_MOVED',
              actor: params.actor,
              entityId: updatedTarget.customerId,
              details: `Moved ${updatedTarget.customerSerial} from ${prevBranch || 'None'} (Pos #${prevPosIdx}) to ${updatedTarget.branchPath} (Pos #${updatedTarget.positionIndex}, Parent: ${updatedTarget.parentSerial || 'HEAD'}). Reason: ${params.reason.trim()}`,
            } satisfies AccountingAuditLogRecord);
          });
        };
      };
    });
  }

  async createMemberAndPlaceInTree(params: {
    name: string;
    category: CustomerCategory;
    businessName?: string;
    phone?: string;
    city?: string;
    address?: string;
    notes?: string;
    treeId?: string;
    sponsorCustomerId?: string | null;
    parentCustomerId?: string | null;
    positionIndex?: number | null;
    placementMode?: 'manual' | 'automatic_bfs';
    isTreeHead?: boolean;
    actor?: string;
  }): Promise<{
    success: boolean;
    customer?: WholesaleCustomer;
    serialNumber?: string;
    placement?: MatrixPlacementNode;
    error?: string;
  }> {
    const actor = params.actor || 'Admin';
    const treeId = params.treeId || 'main';
    const trees = await this.getAllMatrixTrees();
    const treeCfg = trees.find((t) => t.id === treeId) || this.getDefaultMatrixTreeConfig(treeId);

    if (!treeCfg.eligibleCategories.includes(params.category)) {
      return {
        success: false,
        error: `Selected package/category Tier ${params.category} is not eligible for "${treeCfg.treeName}" (allowed: ${treeCfg.eligibleCategories.join(', ')}).`,
      };
    }

    // Pre-validate target parent/slot BEFORE creating customer so failed placement never leaves orphan customer
    const allPlacements = await this.getAllMatrixPlacements();
    const treeNodes = allPlacements.filter((n) => (n.treeId || 'main') === treeId);
    if (treeNodes.length > 0 && params.parentCustomerId) {
      const parent = treeNodes.find((n) => n.customerId === params.parentCustomerId);
      if (!parent) {
        return { success: false, error: 'Selected placement parent is not present in the matrix tree.' };
      }
      if (parent.depth + 1 > treeCfg.maxDepth) {
        return { success: false, error: `Maximum depth (${treeCfg.maxDepth}) reached under ${parent.customerSerial}.` };
      }
      const reqSlot = params.positionIndex || 1;
      if (reqSlot < 1 || reqSlot > treeCfg.positionsPerParent) {
        return { success: false, error: `Position #${reqSlot} exceeds configured positions (${treeCfg.positionsPerParent}).` };
      }
      const parentChildren = (parent.childCustomerIds || [])
        .map((cid) => treeNodes.find((n) => n.customerId === cid))
        .filter((x): x is MatrixPlacementNode => Boolean(x));
      const slotTaken = parentChildren.some((ch, idx) => (ch.positionIndex || idx + 1) === reqSlot);
      if (slotTaken) {
        return { success: false, error: `Position #${reqSlot} under ${parent.customerSerial} is already occupied.` };
      }
    }

    const created = await this.createCustomerWithSerial({
      name: params.name,
      category: params.category,
      businessName: params.businessName,
      phone: params.phone,
      city: params.city,
      address: params.address,
      notes: params.notes,
      status: 'active',
      approvalStatus: 'approved',
    });

    const placed = await this.placeMemberInMatrixAdvanced({
      treeId,
      customerId: created.customer.id,
      sponsorCustomerId: params.sponsorCustomerId ?? null,
      parentCustomerId: params.parentCustomerId ?? null,
      positionIndex: params.positionIndex ?? null,
      placementMode: params.placementMode || (params.parentCustomerId ? 'manual' : treeCfg.placementMode === 'automatic_bfs' ? 'automatic_bfs' : 'manual'),
      isTreeHead: params.isTreeHead || treeNodes.length === 0,
      actor,
      reason: 'New member created & placed from Matrix Management',
    });

    if (!placed.success) {
      // Roll back the newly created customer record so failed placement leaves no orphan
      try {
        const dbRollback = await this.getDb();
        await new Promise<void>((resolve) => {
          const tx = dbRollback.transaction('customers', 'readwrite');
          tx.objectStore('customers').delete(created.customer.id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch {
        // Non-fatal fallback: still report original placement error
      }
      return {
        success: false,
        error: placed.error || 'Member placement failed; customer creation was rolled back.',
      };
    }

    if (params.sponsorCustomerId) {
      created.customer.sponsorCustomerId = params.sponsorCustomerId;
      try {
        const dbSync = await this.getDb();
        await new Promise<void>((resolve) => {
          const tx = dbSync.transaction('customers', 'readwrite');
          tx.objectStore('customers').put(created.customer);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch {
        // Keep placement sponsor intact even if customer mirror write fails
      }
    }

    return {
      success: true,
      customer: created.customer,
      serialNumber: created.serialNumber,
      placement: placed.placement,
    };
  }

  async recordPackageAllocation(params: {
    customerId: string;
    sourceType: 'cash_sale' | 'central_order' | 'direct_c_package';
    saleId?: string;
    invoiceNumber?: string;
    orderId?: string;
    orderNumber?: string;
    sourceKey?: string;
    notes?: string;
    actor?: string;
  }): Promise<{ success: boolean; allocation?: PackageAllocationRecord; error?: string }> {
    const db = await this.getDb();
    const actor = params.actor || 'Admin';
    const computedSourceKey =
      params.sourceKey ||
      (params.saleId
        ? `sale:${params.saleId}`
        : params.orderId
        ? `order:${params.orderId}`
        : `direct:${params.customerId}:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);

    return new Promise((resolve) => {
      const tx = db.transaction(
        ['customers', 'accountingSettings', 'packageAllocations', 'accountingAuditLogs'],
        'readwrite'
      );
      const custStore = tx.objectStore('customers');
      const settingsStore = tx.objectStore('accountingSettings');
      const allocStore = tx.objectStore('packageAllocations');
      const auditStore = tx.objectStore('accountingAuditLogs');

      let created: PackageAllocationRecord | undefined;
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, allocation: created });
        }
      };
      tx.onerror = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Package allocation failed.' });
      };
      tx.onabort = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Package allocation aborted.' });
      };

      const existingByKeyReq = allocStore.index('by_sourceKey').get(computedSourceKey);
      existingByKeyReq.onsuccess = () => {
        if (existingByKeyReq.result) {
          txError = `Duplicate allocation blocked: source "${computedSourceKey}" has already been allocated (${existingByKeyReq.result.allocationNumber}).`;
          tx.abort();
          return;
        }
        const custReq = custStore.get(params.customerId);
        custReq.onsuccess = () => {
          const customer = custReq.result as WholesaleCustomer | undefined;
          if (!customer) {
            txError = 'Selected customer not found.';
            tx.abort();
            return;
          }
          const settingsReq = settingsStore.get('main');
          settingsReq.onsuccess = () => {
            const allAllocReq = allocStore.getAll();
            allAllocReq.onsuccess = () => {
              if (customer.isArchived || customer.approvalStatus === 'rejected' || customer.status !== 'active') {
                txError = `Customer ${customer.serialNumber} is not active/approved and cannot receive a C Package allocation.`;
                tx.abort();
                return;
              }
              if (customer.category !== 'C') {
                txError = `Only Tier C members qualify for C Package Allocation (${customer.serialNumber} is Tier ${customer.category}).`;
                tx.abort();
                return;
              }

              const cfg: AccountingSettings = settingsReq.result || this.getDefaultAccountingSettings();
              const existingAll = (allAllocReq.result || []) as PackageAllocationRecord[];
              const nextNum = existingAll.length + 1;
              const now = new Date().toISOString();

              const basePriceBeforeGst = roundMoney(cfg.cPackagePriceBeforeGst);
              const gstPercent = roundMoney(cfg.gstPercent);
              const gstAmount = roundMoney((basePriceBeforeGst * gstPercent) / 100);
              const grossTotalWithGst = roundMoney(basePriceBeforeGst + gstAmount);

              created = {
                id: `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                allocationNumber: `PKG-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`,
                sourceKey: computedSourceKey,
                sourceType: params.sourceType,
                saleId: params.saleId,
                invoiceNumber: params.invoiceNumber,
                orderId: params.orderId,
                orderNumber: params.orderNumber,
                customerId: customer.id,
                customerSerial: customer.serialNumber,
                customerName: customer.name,
                packageType: 'C',
                basePriceBeforeGst,
                gstPercent,
                gstAmount,
                grossTotalWithGst,
                stockCostAllocation: roundMoney(cfg.productStockCostAllocation),
                commissionPoolAllocation: roundMoney(cfg.commissionPoolAllocation),
                companyProfitAllocation: roundMoney(cfg.companyProfitAllocation),
                unallocatedReserveAllocation: roundMoney(cfg.unallocatedReserveAllocation ?? 0),
                directUplineAmount: roundMoney(cfg.directUplineAmount ?? 0),
                rapidMoneyIssued: false,
                matrixDistributed: false,
                notes: params.notes,
                createdBy: actor,
                createdAt: now,
              };

              allocStore.put(created);
              auditStore.put({
                id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                timestamp: now,
                action: 'PACKAGE_ALLOCATED',
                actor,
                entityId: created.id,
                details: `Allocated ${created.allocationNumber} for ${customer.serialNumber} (${customer.name}): Base ${basePriceBeforeGst}, GST ${gstAmount}, Stock ${created.stockCostAllocation}, Pool ${created.commissionPoolAllocation}, Profit ${created.companyProfitAllocation}.`,
                amountInvolved: basePriceBeforeGst,
              } satisfies AccountingAuditLogRecord);
            };
          };
        };
      };
    });
  }

  async issueRapidMoney(
    customerId: string,
    packageAllocationId: string,
    actor = 'Admin'
  ): Promise<{ success: boolean; commission?: AccountingCommissionRecord; error?: string }> {
    const db = await this.getDb();
    return new Promise((resolve) => {
      const tx = db.transaction(
        [
          'customers',
          'accountingSettings',
          'packageAllocations',
          'accountingCommissions',
          'accountingAuditLogs',
        ],
        'readwrite'
      );

      const custStore = tx.objectStore('customers');
      const settingsStore = tx.objectStore('accountingSettings');
      const allocStore = tx.objectStore('packageAllocations');
      const commStore = tx.objectStore('accountingCommissions');
      const auditStore = tx.objectStore('accountingAuditLogs');

      let issued: AccountingCommissionRecord | undefined;
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, commission: issued });
        }
      };
      tx.onerror = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Rapid Money issuance failed.' });
      };
      tx.onabort = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Rapid Money issuance aborted.' });
      };

      const custReq = custStore.get(customerId);
      custReq.onsuccess = () => {
        const customer = custReq.result as WholesaleCustomer | undefined;
        if (!customer) {
          txError = 'Member not found.';
          tx.abort();
          return;
        }
        const settingsReq = settingsStore.get('main');
        settingsReq.onsuccess = () => {
          const allocReq = allocStore.get(packageAllocationId);
          allocReq.onsuccess = () => {
            const allocation = allocReq.result as PackageAllocationRecord | undefined;
            const allAllocReq = allocStore.getAll();
            allAllocReq.onsuccess = () => {
              const allCommReq = commStore.getAll();
              allCommReq.onsuccess = () => {
                if (
                  customer.isArchived ||
                  customer.approvalStatus === 'rejected' ||
                  customer.status !== 'active' ||
                  customer.category !== 'C'
                ) {
                  txError = `Member ${customer.serialNumber} is not an active eligible C Package member.`;
                  tx.abort();
                  return;
                }
                if (!allocation) {
                  txError = 'Qualifying Package Allocation record not found.';
                  tx.abort();
                  return;
                }
                if (allocation.customerId !== customer.id) {
                  txError = 'Package Allocation belongs to a different member.';
                  tx.abort();
                  return;
                }

                const allComms = (allCommReq.result || []) as AccountingCommissionRecord[];
                const existingRapid = allComms.find(
                  (c) => c.commissionType === 'rapid_money' && c.recipientCustomerId === customer.id
                );
                if (existingRapid) {
                  txError = `Rapid Money already issued once for ${customer.serialNumber} (${existingRapid.allocationNumber}). Duplicate Rapid Money payout blocked.`;
                  tx.abort();
                  return;
                }

                const cfg: AccountingSettings = settingsReq.result || this.getDefaultAccountingSettings();
                const rapidAmount = roundMoney(cfg.rapidMoneyAmount);

                const allAllocs = (allAllocReq.result || []) as PackageAllocationRecord[];
                const totalPool = allAllocs.reduce((s, a) => s + (Number(a.commissionPoolAllocation) || 0), 0);
                const committedPool = allComms.reduce((s, c) => s + (Number(c.grossAmount) || 0), 0);
                const remainingPool = roundMoney(totalPool - committedPool);

                if (rapidAmount > remainingPool + 0.01) {
                  txError = `Insufficient Commission Pool balance (${remainingPool}) for Rapid Money payout (${rapidAmount}).`;
                  tx.abort();
                  return;
                }

                const now = new Date().toISOString();
                issued = {
                  id: `comm-rm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  idempotencyKey: `rapid_money::${customer.id}`,
                  commissionType: 'rapid_money',
                  packageAllocationId: allocation.id,
                  allocationNumber: allocation.allocationNumber,
                  sourceCustomerId: customer.id,
                  sourceCustomerSerial: customer.serialNumber,
                  sourceCustomerName: customer.name,
                  recipientCustomerId: customer.id,
                  recipientCustomerSerial: customer.serialNumber,
                  recipientCustomerName: customer.name,
                  grossAmount: rapidAmount,
                  govDeductionPercent: 0,
                  govDeductionAmount: 0,
                  netPayableAmount: rapidAmount,
                  isGovDeductionExempt: true,
                  settlementStatus: 'pending',
                  settledAmount: 0,
                  createdAt: now,
                  createdBy: actor,
                };

                commStore.put(issued);
                allocStore.put({ ...allocation, rapidMoneyIssued: true });
                auditStore.put({
                  id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  timestamp: now,
                  action: 'RAPID_MONEY_ISSUED',
                  actor,
                  entityId: issued.id,
                  details: `Issued one-time Rapid Money ${rapidAmount} (0% deduction exempt) to ${customer.serialNumber} (${customer.name}) under ${allocation.allocationNumber}.`,
                  amountInvolved: rapidAmount,
                } satisfies AccountingAuditLogRecord);
              };
            };
          };
        };
      };
    });
  }

  getDefaultCommissionRuleConfig(): CommissionRuleConfig {
    const today = new Date().toISOString().slice(0, 10);
    const defaultLevels: CommissionRuleItem[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `rule-lvl-${idx + 1}`,
      code: `LVL_${idx + 1}`,
      name: `Level ${idx + 1} Matrix Commission`,
      category: 'level',
      level: idx + 1,
      calculationMethod: 'fixed_amount',
      percentage: 0,
      fixedAmount: 0,
      calculationBase: 'package_price_before_gst',
      effectiveDate: today,
      isEnabled: true,
    }));

    return {
      id: 'active',
      version: 1,
      effectiveDate: today,
      packageBaseAmount: 101000,
      commissionPoolAmount: 60000,
      gpgMethod: 'percentage',
      gpgPercentage: 0,
      gpgFixedAmount: 0,
      rapidMoneyAmount: 20860,
      govDeductionPercent: 0,
      expenseDeductionPercent: 0,
      collapseMissingLevels: true,
      collapseToUpperEligible: false,
      branchBonusEnabled: false,
      branchDistributionMode: 'upline_chain',
      rules: [
        {
          id: 'rule-rapid',
          code: 'RAPID_MONEY',
          name: 'Package C Rapid Money (₹20,860)',
          category: 'rapid_money',
          calculationMethod: 'fixed_amount',
          percentage: 0,
          fixedAmount: 20860,
          calculationBase: 'commission_pool',
          effectiveDate: today,
          isEnabled: true,
        },
        {
          id: 'rule-gpg',
          code: 'GPG',
          name: 'GPG Distribution Pool Bonus',
          category: 'gpg',
          calculationMethod: 'percentage',
          percentage: 0,
          fixedAmount: 0,
          calculationBase: 'package_price_before_gst',
          effectiveDate: today,
          isEnabled: false,
        },
        ...defaultLevels,
        {
          id: 'rule-pkg-c',
          code: 'PKG_C',
          name: 'Package C Qualifying Rule',
          category: 'package',
          packageCategory: 'C',
          calculationMethod: 'fixed_amount',
          percentage: 0,
          fixedAmount: 0,
          calculationBase: 'package_price_before_gst',
          effectiveDate: today,
          isEnabled: true,
        },
        {
          id: 'rule-rank-lead',
          code: 'RANK_LEADER',
          name: 'Rank Advancement Bonus',
          category: 'rank',
          rankName: 'Senior Wholesale Partner',
          calculationMethod: 'percentage',
          percentage: 0,
          fixedAmount: 0,
          calculationBase: 'package_price_before_gst',
          effectiveDate: today,
          isEnabled: false,
        },
        {
          id: 'rule-branch-ovr',
          code: 'BRANCH_OVERRIDE',
          name: 'Branch Distribution Override',
          category: 'branch',
          branchTarget: 'All Active Branches',
          calculationMethod: 'percentage',
          percentage: 0,
          fixedAmount: 0,
          calculationBase: 'package_price_before_gst',
          effectiveDate: today,
          isEnabled: false,
        },
      ],
      updatedAt: new Date().toISOString(),
      updatedBy: 'System Default',
    };
  }

  async getCommissionRuleConfig(asOfDate?: string): Promise<CommissionRuleConfig> {
    const db = await this.getDb();
    const targetDate = (asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const [activeCfg, history] = await Promise.all([
      new Promise<CommissionRuleConfig | null>((resolve) => {
        if (!db.objectStoreNames.contains('commissionRuleConfigs')) {
          resolve(null);
          return;
        }
        const tx = db.transaction('commissionRuleConfigs', 'readonly');
        const req = tx.objectStore('commissionRuleConfigs').get('active');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      }),
      this.getCommissionConfigHistory(),
    ]);

    const resolved = resolveEffectiveCommissionSnapshot(targetDate, activeCfg, history);
    return resolved || this.getDefaultCommissionRuleConfig();
  }

  async getScheduledCommissionRuleConfigs(referenceDate?: string): Promise<CommissionRuleConfig[]> {
    const todayStr = (referenceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const history = await this.getCommissionConfigHistory();
    const byVersion = new Map<number, CommissionRuleConfig>();
    for (const h of history) {
      if (h.effectiveDate > todayStr && h.snapshotConfig && !byVersion.has(h.version)) {
        byVersion.set(h.version, h.snapshotConfig);
      }
    }
    return Array.from(byVersion.values()).sort((a, b) =>
      a.effectiveDate !== b.effectiveDate
        ? a.effectiveDate.localeCompare(b.effectiveDate)
        : a.version - b.version
    );
  }

  async getCommissionConfigHistory(): Promise<CommissionConfigHistoryRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('commissionConfigHistory')) return [];
    return new Promise((resolve) => {
      const tx = db.transaction('commissionConfigHistory', 'readonly');
      const req = tx.objectStore('commissionConfigHistory').getAll();
      req.onsuccess = () =>
        resolve(
          ((req.result || []) as CommissionConfigHistoryRecord[]).sort((a, b) =>
            b.version !== a.version ? b.version - a.version : b.changedAt.localeCompare(a.changedAt)
          )
        );
      req.onerror = () => resolve([]);
    });
  }

  async saveCommissionRuleConfig(params: {
    config: Omit<CommissionRuleConfig, 'id' | 'version' | 'updatedAt' | 'updatedBy'>;
    effectiveDate: string;
    reason: string;
    actor?: string;
    acknowledgePoolOverflow?: boolean;
  }): Promise<{
    success: boolean;
    config?: CommissionRuleConfig;
    preview?: CommissionConfigPreviewResult;
    error?: string;
  }> {
    const actor = params.actor || 'Admin';
    const effectiveDate = (params.effectiveDate || '').trim() || new Date().toISOString().slice(0, 10);
    const reason = (params.reason || '').trim();
    if (!reason) {
      return { success: false, error: 'Reason for configuration change is required for versioned audit history.' };
    }

    for (const r of params.config.rules) {
      if (!r.allowCombinedMode) {
        if (r.calculationMethod === 'percentage' && (Number(r.percentage) < 0 || Number(r.percentage) > 100)) {
          return { success: false, error: `Invalid percentage for ${r.name}: must be between 0% and 100%.` };
        }
        if (r.calculationMethod === 'fixed_amount' && Number(r.fixedAmount) < 0) {
          return { success: false, error: `Invalid fixed amount for ${r.name}: cannot be negative.` };
        }
      } else {
        if (Number(r.percentage) < 0 || Number(r.percentage) > 100 || Number(r.fixedAmount) < 0) {
          return { success: false, error: `Invalid combined %/₹ values for ${r.name}.` };
        }
      }
    }

    const preview = previewCommissionConfig({
      ...params.config,
      id: 'active',
      version: 0,
      effectiveDate,
      updatedAt: '',
      updatedBy: actor,
    });

    if (preview.exceedsPool && !params.acknowledgePoolOverflow) {
      return {
        success: false,
        preview,
        error: `Allocated commissions (${preview.totalAllocatedAmount}) exceed Commission Pool (${preview.commissionPoolAmount}) by ${Math.abs(preview.remainingCommissionPool)}. Adjust rules or acknowledge override explicitly.`,
      };
    }

    const db = await this.getDb();
    const [existingCfg, allHistory] = await Promise.all([
      this.getCommissionRuleConfig(),
      this.getCommissionConfigHistory(),
    ]);
    const maxHistVer = allHistory.reduce((m, h) => Math.max(m, h.version || 0), 0);
    const nextVersion = Math.max(existingCfg.version || 1, maxHistVer) + 1;
    const now = new Date().toISOString();
    const todayStr = now.slice(0, 10);
    const isFutureScheduled = effectiveDate > todayStr;

    const sanitizedRules: CommissionRuleItem[] = params.config.rules.map((r) => ({
      ...r,
      allowCombinedMode: Boolean(r.allowCombinedMode),
      percentage: r.calculationMethod === 'percentage' || r.allowCombinedMode ? roundMoney(r.percentage) : 0,
      fixedAmount: r.calculationMethod === 'fixed_amount' || r.allowCombinedMode ? roundMoney(r.fixedAmount) : 0,
      effectiveDate,
    }));

    const savedCfg: CommissionRuleConfig = {
      id: 'active',
      version: nextVersion,
      effectiveDate,
      packageBaseAmount: roundMoney(params.config.packageBaseAmount),
      commissionPoolAmount: roundMoney(params.config.commissionPoolAmount),
      gpgMethod: params.config.gpgMethod,
      gpgPercentage: params.config.gpgMethod === 'percentage' ? roundMoney(params.config.gpgPercentage) : 0,
      gpgFixedAmount: params.config.gpgMethod === 'fixed_amount' ? roundMoney(params.config.gpgFixedAmount) : 0,
      rapidMoneyAmount: roundMoney(params.config.rapidMoneyAmount),
      govDeductionPercent: roundMoney(params.config.govDeductionPercent),
      expenseDeductionPercent: roundMoney(params.config.expenseDeductionPercent || 0),
      collapseMissingLevels: Boolean(params.config.collapseMissingLevels),
      collapseToUpperEligible: Boolean(params.config.collapseToUpperEligible),
      branchBonusEnabled: Boolean(params.config.branchBonusEnabled),
      branchDistributionMode: params.config.branchDistributionMode || 'upline_chain',
      poolOverflowAuthorized: preview.exceedsPool && Boolean(params.acknowledgePoolOverflow),
      rules: sanitizedRules,
      updatedAt: now,
      updatedBy: actor,
      changeReason: reason,
    };

    const historyEntries: CommissionConfigHistoryRecord[] = [];
    const oldRuleMap = new Map(existingCfg.rules.map((r) => [r.id, r]));

    for (const newRule of savedCfg.rules) {
      const oldRule = oldRuleMap.get(newRule.id);
      if (
        !oldRule ||
        oldRule.calculationMethod !== newRule.calculationMethod ||
        Boolean(oldRule.allowCombinedMode) !== Boolean(newRule.allowCombinedMode) ||
        oldRule.percentage !== newRule.percentage ||
        oldRule.fixedAmount !== newRule.fixedAmount ||
        oldRule.isEnabled !== newRule.isEnabled ||
        oldRule.calculationBase !== newRule.calculationBase
      ) {
        historyEntries.push({
          id: `cch-${Date.now()}-${newRule.code}-${Math.random().toString(36).slice(2, 6)}`,
          version: nextVersion,
          ruleId: newRule.id,
          ruleCode: newRule.code,
          ruleName: newRule.name,
          previousMethod: oldRule?.calculationMethod || newRule.calculationMethod,
          newMethod: newRule.calculationMethod,
          previousPercentage: oldRule?.percentage || 0,
          newPercentage: newRule.percentage,
          previousAmount: oldRule?.fixedAmount || 0,
          newAmount: newRule.fixedAmount,
          changedBy: actor,
          changedAt: now,
          effectiveDate,
          reason,
          snapshotConfig: savedCfg,
        });
      }
    }

    if (historyEntries.length === 0) {
      historyEntries.push({
        id: `cch-${Date.now()}-cfg-${Math.random().toString(36).slice(2, 6)}`,
        version: nextVersion,
        ruleId: 'config-header',
        ruleCode: 'CONFIG_VER',
        ruleName: 'Global Pool / Policy Configuration',
        previousMethod: existingCfg.gpgMethod,
        newMethod: savedCfg.gpgMethod,
        previousPercentage: existingCfg.gpgPercentage,
        newPercentage: savedCfg.gpgPercentage,
        previousAmount: existingCfg.commissionPoolAmount,
        newAmount: savedCfg.commissionPoolAmount,
        changedBy: actor,
        changedAt: now,
        effectiveDate,
        reason,
        snapshotConfig: savedCfg,
      });
    }

    return new Promise((resolve) => {
      const stores = ['commissionRuleConfigs', 'commissionConfigHistory', 'accountingSettings', 'accountingAuditLogs']
        .filter((s) => db.objectStoreNames.contains(s));
      const tx = db.transaction(stores, 'readwrite');

      // Future-dated configs stay scheduled in commissionConfigHistory without overwriting today's active config!
      if (!isFutureScheduled) {
        tx.objectStore('commissionRuleConfigs').put(savedCfg);
      }

      const histStore = tx.objectStore('commissionConfigHistory');
      for (const h of historyEntries) {
        histStore.put(h);
      }

      // Sync accountingSettings only if effectiveDate <= today so future rules wait for their effective date
      if (!isFutureScheduled && stores.includes('accountingSettings')) {
        const sReq = tx.objectStore('accountingSettings').get('main');
        sReq.onsuccess = () => {
          const accCfg: AccountingSettings = sReq.result || this.getDefaultAccountingSettings();
          const lvlLines = preview.lines.filter((l) => l.category === 'level');
          const syncedRates = Array.from({ length: 8 }, (_, idx) => {
            const lvl = idx + 1;
            const match = lvlLines.find((l) => l.code === `LVL_${lvl}`);
            return {
              level: lvl,
              amount: match ? match.expectedAmount : accCfg.matrixLevelRates[idx]?.amount || 0,
              isActive: match ? match.isEnabled : true,
            };
          });
          tx.objectStore('accountingSettings').put({
            ...accCfg,
            rapidMoneyAmount: savedCfg.rapidMoneyAmount,
            govDeductionPercent: savedCfg.govDeductionPercent,
            passUpMissingLevelsToUpperEligible: savedCfg.collapseMissingLevels,
            passUpUnreachedBeyondRootToTopEligible: savedCfg.collapseToUpperEligible,
            matrixLevelRates: syncedRates,
            updatedAt: now,
            updatedBy: actor,
          });
        };
      }

      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'COMMISSION_RULES_UPDATED',
        actor,
        entityId: `v${nextVersion}`,
        details: `${isFutureScheduled ? 'Scheduled future' : 'Activated'} Commission Config v${nextVersion} (Effective: ${effectiveDate}, Allocated: ${preview.totalAllocatedAmount}/${preview.commissionPoolAmount}). Reason: ${reason}`,
        amountInvolved: preview.totalAllocatedAmount,
      } satisfies AccountingAuditLogRecord);

      tx.oncomplete = () => {
        notifyDbUpdated('accounting');
        resolve({ success: true, config: savedCfg, preview });
      };
      tx.onerror = () => resolve({ success: false, error: tx.error?.message || 'Failed to save commission rules.' });
      tx.onabort = () => resolve({ success: false, error: tx.error?.message || 'Save commission rules aborted.' });
    });
  }

  async distributeMatrixCommission(
    packageAllocationId: string,
    actor = 'Admin',
    options?: { treeId?: string; transactionDate?: string }
  ): Promise<{ success: boolean; commissions?: AccountingCommissionRecord[]; error?: string }> {
    const db = await this.getDb();
    const targetTreeId = options?.treeId || 'main';
    return new Promise((resolve) => {
      const txStores = [
        'customers',
        'accountingSettings',
        'packageAllocations',
        'matrixPlacements',
        'accountingCommissions',
        'accountingAuditLogs',
        'matrixTrees',
        'commissionRuleConfigs',
        'commissionConfigHistory',
      ].filter((s) => db.objectStoreNames.contains(s));

      const tx = db.transaction(txStores, 'readwrite');

      const custStore = tx.objectStore('customers');
      const settingsStore = tx.objectStore('accountingSettings');
      const allocStore = tx.objectStore('packageAllocations');
      const matrixStore = tx.objectStore('matrixPlacements');
      const commStore = tx.objectStore('accountingCommissions');
      const auditStore = tx.objectStore('accountingAuditLogs');
      const treeStore = txStores.includes('matrixTrees') ? tx.objectStore('matrixTrees') : null;
      const cfgHistStore = txStores.includes('commissionConfigHistory') ? tx.objectStore('commissionConfigHistory') : null;

      const createdComms: AccountingCommissionRecord[] = [];
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, commissions: createdComms });
        }
      };
      tx.onerror = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Matrix commission distribution failed.' });
      };
      tx.onabort = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Matrix commission distribution aborted.' });
      };

      const allocReq = allocStore.get(packageAllocationId);
      allocReq.onsuccess = () => {
        const allocation = allocReq.result as PackageAllocationRecord | undefined;
        if (!allocation) {
          txError = 'Package Allocation record not found.';
          tx.abort();
          return;
        }
        const settingsReq = settingsStore.get('main');
        settingsReq.onsuccess = () => {
          const allCustReq = custStore.getAll();
          allCustReq.onsuccess = () => {
            const allMatrixReq = matrixStore.getAll();
            allMatrixReq.onsuccess = () => {
              const allAllocReq = allocStore.getAll();
              allAllocReq.onsuccess = () => {
                const allCommReq = commStore.getAll();
                allCommReq.onsuccess = () => {
                  const loadExtras = (
                    cb: (treeCfg: MatrixTreeConfig, cfgHistory: CommissionConfigHistoryRecord[]) => void
                  ) => {
                    const loadHist = (treeCfg: MatrixTreeConfig) => {
                      if (!cfgHistStore) {
                        cb(treeCfg, []);
                        return;
                      }
                      const hReq = cfgHistStore.getAll();
                      hReq.onsuccess = () => cb(treeCfg, (hReq.result || []) as CommissionConfigHistoryRecord[]);
                    };
                    if (!treeStore) {
                      loadHist(this.getDefaultMatrixTreeConfig(targetTreeId));
                      return;
                    }
                    const tReq = treeStore.get(targetTreeId);
                    tReq.onsuccess = () => loadHist(tReq.result || this.getDefaultMatrixTreeConfig(targetTreeId));
                  };

                  loadExtras((treeCfg, cfgHistory) => {
                    if (allocation.matrixDistributed) {
                      txError = `Matrix commissions have already been distributed for ${allocation.allocationNumber}. Duplicate distribution blocked.`;
                      tx.abort();
                      return;
                    }

                    const cfg: AccountingSettings = settingsReq.result || this.getDefaultAccountingSettings();
                    const txDate = (options?.transactionDate || allocation.createdAt || new Date().toISOString()).slice(0, 10);

                    // Resolve effective versioned CommissionRuleConfig strictly by effectiveDate <= txDate (latest effectiveDate, then version)
                    const effectiveRuleSnapshot: CommissionRuleConfig | null = resolveEffectiveCommissionSnapshot(
                      txDate,
                      null,
                      cfgHistory
                    );

                    const customers = (allCustReq.result || []) as WholesaleCustomer[];
                    const custMap = new Map(customers.map((c) => [c.id, c]));
                    const allPlacements = (allMatrixReq.result || []) as MatrixPlacementNode[];
                    const placements = allPlacements.filter((n) => (n.treeId || 'main') === targetTreeId);
                    const placementMap = new Map(placements.map((p) => [p.customerId, p]));

                    const sourcePlacement = placementMap.get(allocation.customerId);
                    if (!sourcePlacement) {
                      txError = `Member ${allocation.customerSerial} is not placed in the Matrix yet. Place the member in the Matrix first.`;
                      tx.abort();
                      return;
                    }

                    const isNodeEligible = (node: MatrixPlacementNode): boolean => {
                      if (!node.isEligible) return false;
                      const c = custMap.get(node.customerId);
                      if (!c) return false;
                      if (c.isArchived || c.approvalStatus === 'rejected' || c.status !== 'active') return false;
                      const isPremium = Boolean(c.premiumStatus === 'premium' || c.cRankAchieved);
                      if (c.category === 'F' && !isPremium) return false;
                      return treeCfg.eligibleCategories.includes(c.category) || isPremium;
                    };

                    // Build ordered ancestor chain from Level 1 parent upward to root
                    const ancestorChain: MatrixPlacementNode[] = [];
                    const seenIds = new Set<string>([sourcePlacement.customerId]);
                    let cursorParentId = sourcePlacement.parentCustomerId;
                    while (cursorParentId && !seenIds.has(cursorParentId)) {
                      const pNode = placementMap.get(cursorParentId);
                      if (!pNode) break;
                      ancestorChain.push(pNode);
                      seenIds.add(pNode.customerId);
                      cursorParentId = pNode.parentCustomerId;
                    }

                    const topEligibleUpline = [...ancestorChain].reverse().find((n) => isNodeEligible(n)) || null;

                    const allAllocs = (allAllocReq.result || []) as PackageAllocationRecord[];
                    const allComms = (allCommReq.result || []) as AccountingCommissionRecord[];
                    const totalPool = allAllocs.reduce((s, a) => s + (Number(a.commissionPoolAllocation) || 0), 0);
                    const alreadyCommitted = allComms.reduce((s, c) => s + (Number(c.grossAmount) || 0), 0);
                    let availablePool = roundMoney(totalPool - alreadyCommitted);
                    const allocAlreadyCommitted = allComms
                      .filter((c) => c.packageAllocationId === allocation.id)
                      .reduce((s, c) => s + (Number(c.grossAmount) || 0), 0);
                    let allocTotalCommitted = roundMoney(allocAlreadyCommitted);

                    const now = new Date().toISOString();
                    const govPct = roundMoney(effectiveRuleSnapshot ? effectiveRuleSnapshot.govDeductionPercent : cfg.govDeductionPercent);
                    const passUpMissing = effectiveRuleSnapshot
                      ? effectiveRuleSnapshot.collapseMissingLevels
                      : cfg.passUpMissingLevelsToUpperEligible;
                    const passUpUnreached = effectiveRuleSnapshot
                      ? effectiveRuleSnapshot.collapseToUpperEligible
                      : cfg.passUpUnreachedBeyondRootToTopEligible;
                    const maxLevels = Math.max(1, Math.min(20, treeCfg.maxDepth || 8));

                    for (let lvl = 1; lvl <= maxLevels; lvl++) {
                      let grossAmount = 0;
                      let isLevelActive = false;
                      let calcMethod: CommissionCalculationMethod = 'fixed_amount';
                      let baseAmt = allocation.basePriceBeforeGst;
                      let pctApplied = 0;

                      if (effectiveRuleSnapshot) {
                        const ruleItem = effectiveRuleSnapshot.rules.find(
                          (r) => r.category === 'level' && r.level === lvl
                        );
                        if (ruleItem && ruleItem.isEnabled) {
                          isLevelActive = true;
                          calcMethod = ruleItem.calculationMethod;
                          baseAmt =
                            ruleItem.calculationBase === 'commission_pool'
                              ? allocation.commissionPoolAllocation
                              : ruleItem.calculationBase === 'gross_sale'
                              ? allocation.grossTotalWithGst
                              : ruleItem.calculationBase === 'custom_base'
                              ? roundMoney(ruleItem.customBaseAmount || 0)
                              : allocation.basePriceBeforeGst;
                          if (ruleItem.allowCombinedMode) {
                            pctApplied = roundMoney(ruleItem.percentage);
                            grossAmount = roundMoney(
                              (baseAmt * pctApplied) / 100 + (Number(ruleItem.fixedAmount) || 0)
                            );
                          } else if (calcMethod === 'percentage') {
                            pctApplied = roundMoney(ruleItem.percentage);
                            grossAmount = roundMoney((baseAmt * pctApplied) / 100);
                          } else {
                            grossAmount = roundMoney(ruleItem.fixedAmount);
                          }
                        }
                      } else {
                        const rateCfg = cfg.matrixLevelRates.find((r) => r.level === lvl);
                        if (rateCfg && rateCfg.isActive && rateCfg.amount > 0) {
                          isLevelActive = true;
                          grossAmount = roundMoney(rateCfg.amount);
                        }
                      }

                      if (!isLevelActive || grossAmount <= 0) continue;

                      const idempotencyKey = `matrix::${targetTreeId}::${allocation.id}::L${lvl}`;
                      if (allComms.some((c) => c.idempotencyKey === idempotencyKey)) continue;

                      const slotNode = ancestorChain[lvl - 1];
                      let recipient: MatrixPlacementNode | null = null;
                      let passedUpFromLevel: number | undefined;
                      let passedUpFromCustomerId: string | undefined;
                      let passedUpReason: string | undefined;

                      if (slotNode) {
                        if (isNodeEligible(slotNode)) {
                          recipient = slotNode;
                        } else if (passUpMissing) {
                          for (let upIdx = lvl; upIdx < ancestorChain.length; upIdx++) {
                            if (isNodeEligible(ancestorChain[upIdx])) {
                              recipient = ancestorChain[upIdx];
                              passedUpFromLevel = lvl;
                              passedUpFromCustomerId = slotNode.customerId;
                              passedUpReason = `Level ${lvl} member (${slotNode.customerSerial}) ineligible/inactive — passed upward to ${recipient.customerSerial}`;
                              break;
                            }
                          }
                        }
                      } else if (passUpUnreached && topEligibleUpline) {
                        recipient = topEligibleUpline;
                        passedUpFromLevel = lvl;
                        passedUpReason = `Level ${lvl} beyond matrix depth — passed upward to upper eligible member ${topEligibleUpline.customerSerial}`;
                      }

                      if (!recipient) continue;

                      if (
                        !effectiveRuleSnapshot?.poolOverflowAuthorized &&
                        allocTotalCommitted + grossAmount > allocation.commissionPoolAllocation + 0.01
                      ) {
                        txError = `Pool overflow blocked for ${allocation.allocationNumber}: package payout (${roundMoney(
                          allocTotalCommitted + grossAmount
                        )}) exceeds package Commission Pool limit (${allocation.commissionPoolAllocation}) without explicit Admin authorization.`;
                        tx.abort();
                        return;
                      }

                      if (grossAmount > availablePool + 0.01) {
                        txError = `Insufficient Commission Pool balance (${availablePool}) to allocate Matrix Level ${lvl} (${grossAmount}).`;
                        tx.abort();
                        return;
                      }
                      allocTotalCommitted = roundMoney(allocTotalCommitted + grossAmount);
                      availablePool = roundMoney(availablePool - grossAmount);

                      const govDeductionAmount = roundMoney((grossAmount * govPct) / 100);
                      const netPayableAmount = roundMoney(grossAmount - govDeductionAmount);

                      const rec: AccountingCommissionRecord = {
                        id: `comm-mx-${Date.now()}-${lvl}-${Math.random().toString(36).slice(2, 6)}`,
                        idempotencyKey,
                        commissionType: 'matrix',
                        packageAllocationId: allocation.id,
                        allocationNumber: allocation.allocationNumber,
                        sourceCustomerId: allocation.customerId,
                        sourceCustomerSerial: allocation.customerSerial,
                        sourceCustomerName: allocation.customerName,
                        recipientCustomerId: recipient.customerId,
                        recipientCustomerSerial: recipient.customerSerial,
                        recipientCustomerName: recipient.customerName,
                        matrixLevel: lvl,
                        passedUpFromLevel,
                        passedUpFromCustomerId,
                        passedUpReason,
                        grossAmount,
                        govDeductionPercent: govPct,
                        govDeductionAmount,
                        netPayableAmount,
                        isGovDeductionExempt: false,
                        settlementStatus: 'pending',
                        settledAmount: 0,
                        createdAt: now,
                        createdBy: actor,
                        ruleVersion: effectiveRuleSnapshot?.version || 1,
                        effectiveDateApplied: effectiveRuleSnapshot?.effectiveDate || txDate,
                        treeId: targetTreeId,
                        branchPath: sourcePlacement.branchPath,
                        sponsorCustomerId: sourcePlacement.sponsorCustomerId ?? null,
                        calculationMethod: calcMethod,
                        calculationBaseAmount: baseAmt,
                        percentageApplied: calcMethod === 'percentage' ? pctApplied : undefined,
                      };

                      commStore.put(rec);
                      createdComms.push(rec);

                      if (passedUpReason) {
                        auditStore.put({
                          id: `aud-${Date.now()}-pu-${lvl}-${Math.random().toString(36).slice(2, 6)}`,
                          timestamp: now,
                          action: 'LEVEL_PASSED_UP',
                          actor,
                          entityId: rec.id,
                          details: passedUpReason,
                          amountInvolved: grossAmount,
                        } satisfies AccountingAuditLogRecord);
                      }
                    }

                    allocStore.put({ ...allocation, matrixDistributed: true });
                    const totalGrossAllocated = roundMoney(createdComms.reduce((s, c) => s + c.grossAmount, 0));
                    auditStore.put({
                      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                      timestamp: now,
                      action: 'MATRIX_COMMISSION_DISTRIBUTED',
                      actor,
                      entityId: allocation.id,
                      details: `Distributed ${createdComms.length} matrix commission line(s) totaling Gross ${totalGrossAllocated} for ${allocation.allocationNumber} (${allocation.customerSerial}) under Rule v${effectiveRuleSnapshot?.version || 1}.`,
                      amountInvolved: totalGrossAllocated,
                    } satisfies AccountingAuditLogRecord);
                  });
                };
              };
            };
          };
        };
      };
    });
  }

  async recordAccountingSettlement(params: {
    targetType: AccountingSettlementTarget;
    customerId?: string;
    amount: number;
    paymentMethod: 'bank_transfer' | 'cash' | 'fonepay_qr' | 'cheque' | 'tax_challan';
    referenceNumber: string;
    notes?: string;
    idempotencyKey?: string;
    actor?: string;
  }): Promise<{ success: boolean; settlement?: AccountingSettlementRecord; error?: string }> {
    const db = await this.getDb();
    const actor = params.actor || 'Admin';
    const settleAmount = roundMoney(params.amount);

    if (!Number.isFinite(settleAmount) || settleAmount <= 0) {
      return { success: false, error: 'Settlement amount must be greater than ₹0.' };
    }
    if (!params.referenceNumber || !params.referenceNumber.trim()) {
      return { success: false, error: 'Payment / Tax Challan reference number is required.' };
    }

    const idempKey =
      params.idempotencyKey ||
      `settle::${params.targetType}::${params.customerId || 'gov'}::${params.referenceNumber.trim()}::${settleAmount}`;

    return new Promise((resolve) => {
      const tx = db.transaction(
        ['accountingCommissions', 'accountingSettlements', 'packageAllocations', 'customers', 'accountingAuditLogs'],
        'readwrite'
      );

      const commStore = tx.objectStore('accountingCommissions');
      const settStore = tx.objectStore('accountingSettlements');
      const allocStore = tx.objectStore('packageAllocations');
      const custStore = tx.objectStore('customers');
      const auditStore = tx.objectStore('accountingAuditLogs');

      let createdSettlement: AccountingSettlementRecord | undefined;
      let txError: string | undefined;

      tx.oncomplete = () => {
        if (txError) {
          resolve({ success: false, error: txError });
        } else {
          notifyDbUpdated('accounting');
          resolve({ success: true, settlement: createdSettlement });
        }
      };
      tx.onerror = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Settlement failed.' });
      };
      tx.onabort = () => {
        resolve({ success: false, error: txError || tx.error?.message || 'Settlement aborted.' });
      };

      const existingByKeyReq = settStore.index('by_idempotencyKey').get(idempKey);
      existingByKeyReq.onsuccess = () => {
        if (existingByKeyReq.result) {
          txError = `Duplicate payment blocked: settlement with reference "${params.referenceNumber.trim()}" already exists (${existingByKeyReq.result.voucherNumber}).`;
          tx.abort();
          return;
        }

        const custReq = params.customerId ? custStore.get(params.customerId) : null;
        const proceedWithComms = (loadedCust?: WholesaleCustomer) => {
          const allCommReq = commStore.getAll();
          allCommReq.onsuccess = () => {
            const allSettReq = settStore.getAll();
            allSettReq.onsuccess = () => {
              const allAllocReq = allocStore.getAll();
              allAllocReq.onsuccess = () => {
                const custResult = loadedCust;
                const allComms = (allCommReq.result || []) as AccountingCommissionRecord[];
                const allSetts = (allSettReq.result || []) as AccountingSettlementRecord[];
                const allAllocs = (allAllocReq.result || []) as PackageAllocationRecord[];
                const now = new Date().toISOString();
                const voucherNumber = `SET-${new Date().getFullYear()}-${String(allSetts.length + 1).padStart(4, '0')}`;

              if (params.targetType === 'member_payable') {
                if (!params.customerId) {
                  txError = 'Member selection is required for Member Payable settlement.';
                  tx.abort();
                  return;
                }
                const memberComms = allComms
                  .filter((c) => c.recipientCustomerId === params.customerId)
                  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

                const pendingTotal = roundMoney(
                  memberComms.reduce(
                    (sum, c) => sum + Math.max(0, roundMoney(c.netPayableAmount - (Number(c.settledAmount) || 0))),
                    0
                  )
                );

                if (settleAmount > pendingTotal + 0.01) {
                  txError = `Overpayment blocked: Member pending net payable is ${pendingTotal}, cannot settle ${settleAmount}.`;
                  tx.abort();
                  return;
                }

                let remainingToAllocate = settleAmount;
                const touchedIds: string[] = [];
                for (const c of memberComms) {
                  if (remainingToAllocate <= 0.004) break;
                  const linePending = roundMoney(c.netPayableAmount - (Number(c.settledAmount) || 0));
                  if (linePending <= 0.004) continue;
                  const payNow = Math.min(remainingToAllocate, linePending);
                  const newSettled = roundMoney((Number(c.settledAmount) || 0) + payNow);
                  const isFullySettled = Math.abs(c.netPayableAmount - newSettled) <= 0.01;
                  commStore.put({
                    ...c,
                    settledAmount: isFullySettled ? c.netPayableAmount : newSettled,
                    settlementStatus: isFullySettled ? 'settled' : 'partially_settled',
                  });
                  touchedIds.push(c.id);
                  remainingToAllocate = roundMoney(remainingToAllocate - payNow);
                }

                const recipientSerial = custResult?.serialNumber || memberComms[0]?.recipientCustomerSerial || '';
                const recipientName = custResult?.name || memberComms[0]?.recipientCustomerName || 'Member';

                createdSettlement = {
                  id: `sett-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  voucherNumber,
                  idempotencyKey: idempKey,
                  targetType: 'member_payable',
                  customerId: params.customerId,
                  customerSerial: recipientSerial,
                  recipientName: `${recipientSerial ? `${recipientSerial} · ` : ''}${recipientName}`,
                  amount: settleAmount,
                  paymentMethod: params.paymentMethod,
                  referenceNumber: params.referenceNumber.trim(),
                  notes: params.notes,
                  commissionIds: touchedIds,
                  settledAt: now,
                  settledBy: actor,
                };
                settStore.put(createdSettlement);
                auditStore.put({
                  id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  timestamp: now,
                  action: 'MEMBER_SETTLEMENT',
                  actor,
                  entityId: createdSettlement.id,
                  details: `Settled ${settleAmount} to ${createdSettlement.recipientName} via ${params.paymentMethod} (${params.referenceNumber.trim()}).`,
                  amountInvolved: settleAmount,
                } satisfies AccountingAuditLogRecord);
              } else if (params.targetType === 'gov_deduction_tax') {
                const totalWithheld = roundMoney(
                  allComms.reduce((s, c) => s + (Number(c.govDeductionAmount) || 0), 0)
                );
                const alreadyRemitted = roundMoney(
                  allSetts
                    .filter((s) => s.targetType === 'gov_deduction_tax')
                    .reduce((s, r) => s + (Number(r.amount) || 0), 0)
                );
                const pendingTax = roundMoney(totalWithheld - alreadyRemitted);
                if (settleAmount > pendingTax + 0.01) {
                  txError = `Overpayment blocked: Pending Government Deduction Tax Payable is ${pendingTax}, cannot remit ${settleAmount}.`;
                  tx.abort();
                  return;
                }

                createdSettlement = {
                  id: `sett-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  voucherNumber,
                  idempotencyKey: idempKey,
                  targetType: 'gov_deduction_tax',
                  recipientName: 'Government Tax Authority (11.11% TDS / Withholding)',
                  amount: settleAmount,
                  paymentMethod: params.paymentMethod,
                  referenceNumber: params.referenceNumber.trim(),
                  notes: params.notes,
                  settledAt: now,
                  settledBy: actor,
                };
                settStore.put(createdSettlement);
                auditStore.put({
                  id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  timestamp: now,
                  action: 'GOV_TAX_SETTLEMENT',
                  actor,
                  entityId: createdSettlement.id,
                  details: `Remitted 11.11% Government Tax ${settleAmount} via ${params.paymentMethod} (Challan: ${params.referenceNumber.trim()}).`,
                  amountInvolved: settleAmount,
                } satisfies AccountingAuditLogRecord);
              } else {
                const totalGst = roundMoney(
                  allAllocs.reduce((s, a) => s + (Number(a.gstAmount) || 0), 0)
                );
                const alreadyRemittedGst = roundMoney(
                  allSetts
                    .filter((s) => s.targetType === 'gov_gst_remittance')
                    .reduce((s, r) => s + (Number(r.amount) || 0), 0)
                );
                const pendingGst = roundMoney(totalGst - alreadyRemittedGst);
                if (settleAmount > pendingGst + 0.01) {
                  txError = `Overpayment blocked: Pending GST Payable is ${pendingGst}, cannot remit ${settleAmount}.`;
                  tx.abort();
                  return;
                }

                createdSettlement = {
                  id: `sett-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  voucherNumber,
                  idempotencyKey: idempKey,
                  targetType: 'gov_gst_remittance',
                  recipientName: 'Government GST Treasury',
                  amount: settleAmount,
                  paymentMethod: params.paymentMethod,
                  referenceNumber: params.referenceNumber.trim(),
                  notes: params.notes,
                  settledAt: now,
                  settledBy: actor,
                };
                settStore.put(createdSettlement);
                auditStore.put({
                  id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  timestamp: now,
                  action: 'GOV_TAX_SETTLEMENT',
                  actor,
                  entityId: createdSettlement.id,
                  details: `Remitted GST ${settleAmount} via ${params.paymentMethod} (Challan: ${params.referenceNumber.trim()}).`,
                  amountInvolved: settleAmount,
                } satisfies AccountingAuditLogRecord);
              }
            };
          };
        };
        };
        if (custReq) {
          custReq.onsuccess = () => proceedWithComms(custReq.result as WholesaleCustomer | undefined);
        } else {
          proceedWithComms(undefined);
        }
      };
    });
  }

  // ============================================================================
  // V8 ENGINE: ATOMIC COUNTERS, UNIFIED RULES (F/B/C), BINARY L/R, C RANK,
  // WALLET APPROVAL/RELEASE/ADJUSTMENTS, GPG SWITCH, TOKENS, ENTITLEMENTS,
  // CENTRAL ORDER LIFECYCLE & TRADE INQUIRIES
  // ============================================================================

  private async getAllFromStore<T>(storeName: string): Promise<T[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains(storeName)) return [];
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result || []) as T[]);
      req.onerror = () => resolve([]);
    });
  }

  async getNextCounterSequence(key: string, minimumSeed = 0): Promise<number> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('systemCounters', 'readwrite');
      const store = tx.objectStore('systemCounters');
      const getReq = store.get(key);
      let nextVal = minimumSeed + 1;
      getReq.onsuccess = () => {
        const rec = getReq.result as SystemCounterRecord | undefined;
        const current = Math.max(rec?.lastNumber || 0, minimumSeed);
        nextVal = current + 1;
        store.put({
          key,
          lastNumber: nextVal,
          updatedAt: new Date().toISOString(),
        } satisfies SystemCounterRecord);
      };
      getReq.onerror = () => reject(getReq.error);
      tx.oncomplete = () => resolve(nextVal);
      tx.onerror = () => reject(tx.error);
    });
  }

  async generateDailyOrderNumber(dateObj: Date = new Date()): Promise<string> {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    const dayStr = `${y}${m}${d}`;
    const existing = await this.getAllCentralOrders();
    const prefix = `ORD-${dayStr}-`;
    let maxExisting = 0;
    for (const o of existing) {
      if (o.orderNumber && o.orderNumber.startsWith(prefix)) {
        const parsed = parseInt(o.orderNumber.slice(prefix.length), 10);
        if (!isNaN(parsed) && parsed > maxExisting) maxExisting = parsed;
      }
    }
    const seq = await this.getNextCounterSequence(`order_daily_${dayStr}`, maxExisting);
    return `${prefix}${String(seq).padStart(3, '0')}`;
  }

  async generateSequentialDocumentNumber(counterKey: string, prefix: string, existingNumbers: string[] = []): Promise<string> {
    let maxExisting = 0;
    for (const num of existingNumbers) {
      if (num && num.startsWith(prefix)) {
        const parsed = parseInt(num.slice(prefix.length), 10);
        if (!isNaN(parsed) && parsed > maxExisting) maxExisting = parsed;
      }
    }
    const seq = await this.getNextCounterSequence(counterKey, maxExisting);
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }

  // --------------------------------------------------------------------------
  // UNIFIED SINGLE SOURCE OF TRUTH BUSINESS RULES (F / B / C, C RANK, BINARY, GPG, TOKENS, RELEASE)
  // --------------------------------------------------------------------------

  async getBusinessRuleConfig(): Promise<BusinessRuleConfig> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('businessRules')) {
      return createDefaultBusinessRuleConfig();
    }
    const stored = await new Promise<BusinessRuleConfig | undefined>((resolve) => {
      const tx = db.transaction('businessRules', 'readonly');
      const req = tx.objectStore('businessRules').get('active');
      req.onsuccess = () => resolve(req.result as BusinessRuleConfig | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (stored && stored.packages?.C && stored.packages?.B && stored.packages?.F) {
      return stored;
    }
    // Initialize non-destructively from existing AccountingSettings if present so Package C stays 1:1
    const defaults = createDefaultBusinessRuleConfig();
    const acc = await this.getAccountingSettings();
    defaults.packages.C.priceBeforeGst = acc.cPackagePriceBeforeGst || 101000;
    defaults.packages.C.gstPercent = acc.gstPercent ?? 12;
    defaults.packages.C.stockCostAllocation = acc.productStockCostAllocation ?? 40400;
    defaults.packages.C.commissionPoolAllocation = acc.commissionPoolAllocation ?? 75080;
    defaults.packages.C.companyProfitAllocation = acc.companyProfitAllocation ?? 0;
    defaults.packages.C.unallocatedReserveAllocation = acc.unallocatedReserveAllocation ?? 670;
    defaults.packages.C.directUplineAmount = acc.directUplineAmount ?? 17910;
    defaults.binary.enabled = false;
    defaults.binary.govDeductionPercent = acc.govDeductionPercent ?? 10;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('businessRules', 'readwrite');
      tx.objectStore('businessRules').put(defaults);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return defaults;
  }

  async getBusinessRuleHistory(): Promise<BusinessRuleHistoryRecord[]> {
    const rows = await this.getAllFromStore<BusinessRuleHistoryRecord>('businessRuleHistory');
    return rows.sort((a, b) => b.version - a.version || b.changedAt.localeCompare(a.changedAt));
  }

  async saveBusinessRuleConfig(params: {
    config: BusinessRuleConfig;
    actor?: string;
    changeNotes?: string;
  }): Promise<{ success: boolean; config?: BusinessRuleConfig; error?: string }> {
    const actor = params.actor || 'Admin';
    const nextCfg = params.config;
    for (const cat of ['F', 'B', 'C'] as const) {
      const pkgCheck = validatePackageSplit(nextCfg.packages[cat]);
      if (!pkgCheck.valid) {
        return { success: false, error: pkgCheck.error };
      }
    }

    const current = await this.getBusinessRuleConfig();
    const nextVersion = (current?.version || 0) + 1;
    const now = new Date().toISOString();
    const saved: BusinessRuleConfig = {
      ...nextCfg,
      id: 'active',
      version: nextVersion,
      updatedAt: now,
      updatedBy: actor,
      changeNotes: params.changeNotes || nextCfg.changeNotes || `Updated rules v${nextVersion}`,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['businessRules', 'businessRuleHistory'], 'readwrite');
      tx.objectStore('businessRules').put(saved);
      tx.objectStore('businessRuleHistory').put({
        id: `brh-${Date.now()}-${nextVersion}`,
        version: nextVersion,
        effectiveDate: saved.effectiveDate,
        changedBy: actor,
        changedAt: now,
        changeNotes: saved.changeNotes || `v${nextVersion}`,
        snapshot: saved,
      } satisfies BusinessRuleHistoryRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Keep Category C defaults synchronized in accountingSettings & AppSettings.cbfAmounts
    try {
      const curAcc = await this.getAccountingSettings();
      await this.saveAccountingSettings(
        {
          ...curAcc,
          cPackagePriceBeforeGst: saved.packages.C.priceBeforeGst,
          productStockCostAllocation: saved.packages.C.stockCostAllocation,
          commissionPoolAllocation: saved.packages.C.commissionPoolAllocation,
          companyProfitAllocation: saved.packages.C.companyProfitAllocation,
          gstPercent: saved.packages.C.gstPercent,
          govDeductionPercent: saved.binary.govDeductionPercent,
        },
        actor
      );
    } catch {
      // Non-fatal sync if Matrix Level rates validation holds custom values
    }

    notifyDbUpdated('businessRules');
    return { success: true, config: saved };
  }

  // --------------------------------------------------------------------------
  // F / B / C PACKAGE ALLOCATION & PACKAGE UPGRADE + ENTITLEMENT LOCK
  // --------------------------------------------------------------------------

  async recordPackageAllocationForPackage(params: {
    customerId: string;
    packageType: CustomerCategory;
    sourceType: 'cash_sale' | 'central_order' | 'direct_c_package' | 'package_upgrade';
    sourceKey?: string;
    saleId?: string;
    invoiceNumber?: string;
    orderId?: string;
    orderNumber?: string;
    upgradeFromCategory?: CustomerCategory;
    upgradeDeltaOnly?: boolean;
    notes?: string;
    actor?: string;
    autoMatchBinary?: boolean;
  }): Promise<{ success: boolean; allocation?: PackageAllocationRecord; error?: string }> {
    const cust = await this.getCustomer(params.customerId);
    if (!cust) return { success: false, error: 'Customer not found.' };
    if (cust.isArchived || cust.approvalStatus === 'rejected') {
      return { success: false, error: 'Rejected or archived customer cannot receive package allocations.' };
    }

    const rules = await this.getBusinessRuleConfig();
    const pkgDef = rules.packages[params.packageType];
    if (!pkgDef) return { success: false, error: `Invalid package type "${params.packageType}".` };

    let basePrice = roundMoney(pkgDef.priceBeforeGst);
    const stockCost = roundMoney(pkgDef.stockCostAllocation);
    let poolAlloc = roundMoney(pkgDef.commissionPoolAllocation);
    let profitAlloc = roundMoney(pkgDef.companyProfitAllocation);
    let reserveAlloc = roundMoney(pkgDef.unallocatedReserveAllocation ?? 0);
    let directUplineAlloc = roundMoney(pkgDef.directUplineAmount ?? 0);
    let bvCredit = roundMoney(pkgDef.binaryBvCredit);
    let upgradeDeltaAmount: number | undefined;

    if (params.upgradeFromCategory && params.upgradeFromCategory !== params.packageType && params.upgradeDeltaOnly) {
      const oldPkg = rules.packages[params.upgradeFromCategory];
      const ratio = basePrice > 0 ? Math.max(0, (basePrice - (oldPkg?.priceBeforeGst || 0)) / basePrice) : 1;
      upgradeDeltaAmount = roundMoney(Math.max(0, basePrice - (oldPkg?.priceBeforeGst || 0)));
      basePrice = upgradeDeltaAmount;
      poolAlloc = roundMoney(poolAlloc * ratio);
      profitAlloc = roundMoney(profitAlloc * ratio);
      reserveAlloc = roundMoney(reserveAlloc * ratio);
      directUplineAlloc = roundMoney(directUplineAlloc * ratio);
      bvCredit = roundMoney(bvCredit * ratio);
    }

    const gstAmount = roundMoney((basePrice * (pkgDef.gstPercent || 0)) / 100);
    const grossTotalWithGst = roundMoney(basePrice + gstAmount);
    const now = new Date().toISOString();
    const existingAllocs = await this.getAllPackageAllocations();
    const sourceKey = params.sourceKey || `pkg:${cust.id}:${params.packageType}:${Date.now()}`;
    if (existingAllocs.some((a) => a.sourceKey === sourceKey)) {
      return { success: false, error: `Duplicate package allocation blocked for key "${sourceKey}".` };
    }

    const allocNumber = await this.generateSequentialDocumentNumber(
      'package_allocations',
      `PKG-${new Date().getFullYear()}-`,
      existingAllocs.map((a) => a.allocationNumber)
    );

    const record: PackageAllocationRecord = {
      id: `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      allocationNumber: allocNumber,
      sourceKey,
      sourceType: params.sourceType === 'package_upgrade' ? 'direct_c_package' : params.sourceType,
      saleId: params.saleId,
      invoiceNumber: params.invoiceNumber,
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      customerName: cust.name,
      packageType: params.packageType,
      packageUpgradeFrom: params.upgradeFromCategory,
      upgradeDeltaAmount,
      basePriceBeforeGst: basePrice,
      gstPercent: pkgDef.gstPercent,
      gstAmount,
      grossTotalWithGst,
      stockCostAllocation: stockCost,
      commissionPoolAllocation: poolAlloc,
      companyProfitAllocation: profitAlloc,
      unallocatedReserveAllocation: reserveAlloc,
      directUplineAmount: directUplineAlloc,
      rapidMoneyIssued: false,
      matrixDistributed: false,
      binaryMatched: false,
      binaryBvCredit: bvCredit,
      ruleVersionApplied: rules.version,
      effectiveDateApplied: rules.effectiveDate,
      notes: params.notes,
      createdBy: params.actor || 'Admin',
      createdAt: now,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['packageAllocations', 'customers', 'serialUsers', 'accountingAuditLogs'], 'readwrite');
      tx.objectStore('packageAllocations').put(record);
      if (params.upgradeFromCategory && params.upgradeFromCategory !== params.packageType) {
        const updatedCust: WholesaleCustomer = {
          ...cust,
          initialPackageCategory: cust.initialPackageCategory || params.upgradeFromCategory,
          upgradedFromCategory: params.upgradeFromCategory,
          upgradedToCAt: params.packageType === 'C' ? now : cust.upgradedToCAt,
          category: params.packageType,
          updatedAt: now,
        };
        tx.objectStore('customers').put(updatedCust);
      }
      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'PACKAGE_ALLOCATED',
        actor: params.actor || 'Admin',
        entityId: record.id,
        details: `Allocated Package ${params.packageType}${params.upgradeFromCategory ? ` (Upgrade from ${params.upgradeFromCategory})` : ''} (${allocNumber}) for ${cust.serialNumber}. Base ${basePrice}, Pool ${poolAlloc}, Profit ${profitAlloc}.`,
        amountInvolved: basePrice,
      } satisfies AccountingAuditLogRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    if (params.upgradeFromCategory && cust.serialNumber) {
      const su = await this.getSerialUserByNumber(cust.serialNumber);
      if (su) {
        await this.saveSerialUser({ ...su, category: params.packageType, updatedAt: now });
      }
    }

    // Ensure Entitlement Ledger is provisioned locking the current rule version
    await this.ensureCustomerEntitlement(cust.id, params.packageType);

    // Re-evaluate C Rank for customer and their sponsor
    await this.recalculateCustomerCRank(cust.id);
    if (cust.sponsorCustomerId) {
      await this.recalculateCustomerCRank(cust.sponsorCustomerId);
    }

    // Binary Plan is frozen (Matrix Plan is the ONLY active network plan).
    // Historical Binary records remain preserved read-only.

    notifyDbUpdated('packageAllocations');
    notifyDbUpdated('customers');
    return { success: true, allocation: record };
  }

  // --------------------------------------------------------------------------
  // PERMANENT C RANK EVALUATION (SEPARATE FROM TREE DEPTH LEVEL)
  // --------------------------------------------------------------------------

  async recalculateCustomerCRank(customerId: string): Promise<{
    achieved: boolean;
    optionMatched: string;
    explanation: string;
  }> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return { achieved: false, optionMatched: 'none', explanation: 'Customer not found' };

    const [rules, allCustomers, allPlacements, allBinaryNodes] = await Promise.all([
      this.getBusinessRuleConfig(),
      this.getAllCustomers(),
      this.getAllMatrixPlacements(),
      this.getAllBinaryNodes(),
    ]);

    const directMap = new Map<string, WholesaleCustomer>();
    for (const c of allCustomers) {
      if (c.sponsorCustomerId === customerId && c.id !== customerId) {
        directMap.set(c.id, c);
      }
    }
    for (const p of allPlacements) {
      if (p.sponsorCustomerId === customerId && p.customerId !== customerId) {
        const refCust = allCustomers.find((c) => c.id === p.customerId);
        if (refCust) directMap.set(refCust.id, refCust);
      }
    }
    for (const b of allBinaryNodes) {
      if (b.sponsorCustomerId === customerId && b.customerId !== customerId) {
        const refCust = allCustomers.find((c) => c.id === b.customerId);
        if (refCust) directMap.set(refCust.id, refCust);
      }
    }

    const evalRes = evaluatePermanentCRank({
      customerId,
      alreadyAchieved: cust.cRankAchieved,
      alreadyAchievedAt: cust.cRankAchievedAt,
      alreadyAchievedOption: cust.cRankOptionMatched,
      directReferrals: Array.from(directMap.values()).map((r) => ({
        customerId: r.id,
        category: r.category,
        initialPackageCategory: r.initialPackageCategory || r.category,
        upgradedToCAt: r.upgradedToCAt,
        isActiveOrQualified: !r.isArchived && r.approvalStatus !== 'rejected' && r.status === 'active',
      })),
      rule: rules.cRank,
    });

    if (evalRes.achieved && !cust.cRankAchieved) {
      const now = new Date().toISOString();
      await this.saveCustomer({
        ...cust,
        cRankAchieved: true,
        cRankAchievedAt: now,
        cRankOptionMatched: evalRes.optionMatched === 'option_1' || evalRes.optionMatched === 'option_2' ? evalRes.optionMatched : 'option_1',
        updatedAt: now,
      });
    }

    return {
      achieved: evalRes.achieved,
      optionMatched: evalRes.optionMatched,
      explanation: evalRes.explanation,
    };
  }

  // --------------------------------------------------------------------------
  // BINARY LEFT / RIGHT TREE & MATCHING ENGINE (CONSERVES MATRIX TREE UNTOUCHED)
  // --------------------------------------------------------------------------

  async getAllBinaryNodes(): Promise<BinaryTreeNode[]> {
    return this.getAllFromStore<BinaryTreeNode>('binaryNodes');
  }

  /**
   * Direct O(1) key lookup for a customer's binary node (id === customerId), with safe fallback.
   */
  async getBinaryNodeByCustomer(customerId: string): Promise<BinaryTreeNode | null> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('binaryNodes')) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('binaryNodes', 'readonly');
      const store = tx.objectStore('binaryNodes');
      const req = store.get(customerId);
      req.onsuccess = () => {
        const direct = req.result as BinaryTreeNode | undefined;
        if (direct && direct.customerId === customerId) {
          resolve(direct);
          return;
        }
        // Fallback only for any legacy record where id !== customerId
        const scanReq = store.openCursor();
        scanReq.onsuccess = () => {
          const cursor = scanReq.result;
          if (!cursor) {
            resolve(null);
            return;
          }
          const val = cursor.value as BinaryTreeNode;
          if (val.customerId === customerId) {
            resolve(val);
            return;
          }
          cursor.continue();
        };
        scanReq.onerror = () => reject(scanReq.error);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getAllBinaryMatchLogs(): Promise<BinaryMatchLogRecord[]> {
    const logs = await this.getAllFromStore<BinaryMatchLogRecord>('binaryMatchLogs');
    return logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async placeMemberInBinaryTree(params: {
    customerId: string;
    parentNodeId: string | null;
    side: 'ROOT' | 'L' | 'R';
    sponsorCustomerId?: string | null;
    actor?: string;
  }): Promise<{ success: boolean; node?: BinaryTreeNode; error?: string }> {
    void params;
    return {
      success: false,
      error: 'Binary Plan is retired and read-only. Matrix Plan is the only active network plan; historical Binary records are preserved.',
    };
  }

  async runBinaryMatchingForPackage(
    packageAllocationId: string,
    actor = 'Admin'
  ): Promise<{ success: boolean; matchLogs?: BinaryMatchLogRecord[]; error?: string }> {
    void packageAllocationId;
    void actor;
    return {
      success: false,
      error: 'Binary matching is disabled. Matrix Plan is the only active network plan; historical Binary payouts remain preserved read-only.',
    };
  }

  // --------------------------------------------------------------------------
  // COMMISSION WALLET STAGES (PENDING -> APPROVED -> RELEASED) & ADJUSTMENTS
  // --------------------------------------------------------------------------

  async getAllCommissionAdjustments(): Promise<CommissionAdjustmentRecord[]> {
    const rows = await this.getAllFromStore<CommissionAdjustmentRecord>('commissionAdjustments');
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async approveCommissionRecords(commissionIds: string[], actor = 'Admin'): Promise<{ success: boolean; count: number; error?: string }> {
    if (!commissionIds.length) return { success: false, count: 0, error: 'Select at least one commission entry to approve.' };
    const allComms = await this.getAllAccountingCommissions();
    const targets = allComms.filter((c) => commissionIds.includes(c.id) && (c.walletStage || 'pending') === 'pending');
    if (targets.length === 0) return { success: false, count: 0, error: 'No Pending commissions matched selection.' };

    const now = new Date().toISOString();
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['accountingCommissions', 'accountingAuditLogs'], 'readwrite');
      const s = tx.objectStore('accountingCommissions');
      for (const c of targets) {
        s.put({
          ...c,
          walletStage: 'approved',
          approvedAt: now,
          approvedBy: actor,
        });
      }
      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'COMMISSION_RULES_UPDATED',
        actor,
        entityId: targets[0].id,
        details: `Admin approved ${targets.length} commission record(s) into Approved Wallet stage.`,
        amountInvolved: roundMoney(targets.reduce((sum, c) => sum + c.netPayableAmount, 0)),
      } satisfies AccountingAuditLogRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    notifyDbUpdated('accountingCommissions');
    return { success: true, count: targets.length };
  }

  async releaseMonthlyCommissions(params: {
    customerId?: string;
    actor?: string;
    issueTokens?: boolean;
  }): Promise<{ success: boolean; releasedCount: number; releasedNetTotal: number; tokensIssued: number; error?: string }> {
    const actor = params.actor || 'Admin';
    const [allComms, rules] = await Promise.all([
      this.getAllAccountingCommissions(),
      this.getBusinessRuleConfig(),
    ]);
    const eligible = allComms.filter((c) => {
      if (params.customerId && c.recipientCustomerId !== params.customerId) return false;
      const stage = c.walletStage || 'pending';
      return stage === 'approved' || (!rules.release.requireAdminApprovalBeforeRelease && stage === 'pending');
    });

    if (eligible.length === 0) {
      return { success: false, releasedCount: 0, releasedNetTotal: 0, tokensIssued: 0, error: 'No Approved commissions ready for release.' };
    }

    const now = new Date().toISOString();
    const batchId = `REL-${now.slice(0, 7)}-${Date.now().toString().slice(-4)}`;
    let releasedNetTotal = 0;
    const perCustomerReleased = new Map<string, { serial: string; name: string; net: number }>();

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['accountingCommissions', 'accountingAuditLogs'], 'readwrite');
      const s = tx.objectStore('accountingCommissions');
      for (const c of eligible) {
        s.put({
          ...c,
          walletStage: 'released',
          approvedAt: c.approvedAt || now,
          approvedBy: c.approvedBy || actor,
          releasedAt: now,
          releaseBatchId: batchId,
        });
        releasedNetTotal = roundMoney(releasedNetTotal + c.netPayableAmount);
        const cur = perCustomerReleased.get(c.recipientCustomerId) || {
          serial: c.recipientCustomerSerial,
          name: c.recipientCustomerName,
          net: 0,
        };
        cur.net = roundMoney(cur.net + c.netPayableAmount);
        perCustomerReleased.set(c.recipientCustomerId, cur);
      }
      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'MEMBER_SETTLEMENT',
        actor,
        entityId: batchId,
        details: `Released batch ${batchId}: ${eligible.length} approved commission(s) moved to Released Wallet (Net ${releasedNetTotal}).`,
        amountInvolved: releasedNetTotal,
      } satisfies AccountingAuditLogRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    let totalTokensIssued = 0;
    if (params.issueTokens !== false && rules.token.enabled && rules.token.autoIssuePercentOfReleasedNet > 0) {
      for (const [custId, info] of perCustomerReleased.entries()) {
        const tokenInr = roundMoney((info.net * rules.token.autoIssuePercentOfReleasedNet) / 100);
        const tokenUnits = rules.token.inrPerToken > 0 ? roundMoney(tokenInr / rules.token.inrPerToken) : 0;
        if (tokenUnits > 0) {
          await this.issueTokensToCustomer({
            customerId: custId,
            tokens: tokenUnits,
            reason: `Monthly release batch ${batchId}`,
            actor,
          });
          totalTokensIssued = roundMoney(totalTokensIssued + tokenUnits);
        }
      }
    }

    notifyDbUpdated('accountingCommissions');
    return {
      success: true,
      releasedCount: eligible.length,
      releasedNetTotal,
      tokensIssued: totalTokensIssued,
    };
  }

  async recordCommissionAdjustment(params: {
    customerId: string;
    adjustmentType: 'credit' | 'debit';
    amount: number;
    reason: string;
    walletStageTarget?: 'pending' | 'approved' | 'released';
    actor?: string;
  }): Promise<{ success: boolean; adjustment?: CommissionAdjustmentRecord; error?: string }> {
    const cust = await this.getCustomer(params.customerId);
    if (!cust) return { success: false, error: 'Member not found.' };
    const amt = roundMoney(params.amount);
    if (amt <= 0) return { success: false, error: 'Adjustment amount must be greater than zero.' };
    if (!params.reason || !params.reason.trim()) {
      return { success: false, error: 'Mandatory audit reason is required for commission adjustments.' };
    }

    const signedAmount = params.adjustmentType === 'credit' ? amt : -amt;
    const now = new Date().toISOString();
    const actor = params.actor || 'Admin';
    const stage = params.walletStageTarget || 'approved';
    const commId = `comm-adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const commRecord: AccountingCommissionRecord = {
      id: commId,
      idempotencyKey: `adj:${cust.id}:${Date.now()}:${Math.random().toString(36).slice(2, 5)}`,
      commissionType: 'matrix',
      commissionSourceTag: 'manual_adjustment',
      packageAllocationId: 'MANUAL_ADJUSTMENT',
      allocationNumber: 'MANUAL-ADJ',
      sourceCustomerId: cust.id,
      sourceCustomerSerial: cust.serialNumber,
      sourceCustomerName: cust.name,
      recipientCustomerId: cust.id,
      recipientCustomerSerial: cust.serialNumber,
      recipientCustomerName: cust.name,
      grossAmount: signedAmount,
      govDeductionPercent: 0,
      govDeductionAmount: 0,
      netPayableAmount: signedAmount,
      isGovDeductionExempt: true,
      settlementStatus: 'pending',
      walletStage: stage,
      approvedAt: stage !== 'pending' ? now : undefined,
      approvedBy: stage !== 'pending' ? actor : undefined,
      releasedAt: stage === 'released' ? now : undefined,
      settledAmount: 0,
      createdAt: now,
      createdBy: actor,
    };

    const adjRecord: CommissionAdjustmentRecord = {
      id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      customerName: cust.name,
      adjustmentType: params.adjustmentType,
      amount: amt,
      walletStageTarget: stage,
      reason: params.reason.trim(),
      commissionRecordId: commId,
      createdBy: actor,
      createdAt: now,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['accountingCommissions', 'commissionAdjustments', 'accountingAuditLogs'], 'readwrite');
      tx.objectStore('accountingCommissions').put(commRecord);
      tx.objectStore('commissionAdjustments').put(adjRecord);
      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'COMMISSION_RULES_UPDATED',
        actor,
        entityId: adjRecord.id,
        details: `Manual Commission ${params.adjustmentType.toUpperCase()} (${amt}) for ${cust.serialNumber} (${stage}): ${params.reason.trim()}`,
        amountInvolved: amt,
      } satisfies AccountingAuditLogRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    notifyDbUpdated('accountingCommissions');
    return { success: true, adjustment: adjRecord };
  }

  // --------------------------------------------------------------------------
  // GPG MONTHLY ELIGIBILITY & NEXT-MONTH SWITCH (NO RETROACTIVE CLAWBACK)
  // --------------------------------------------------------------------------

  async getAllGpgMonthlyStates(): Promise<GpgMonthlyStateRecord[]> {
    return this.getAllFromStore<GpgMonthlyStateRecord>('gpgMonthlyStates');
  }

  async getOrInitGpgState(customerId: string, monthKey: string = new Date().toISOString().slice(0, 7)): Promise<GpgMonthlyStateRecord | null> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return null;
    const all = await this.getAllGpgMonthlyStates();
    const id = `${customerId}::${monthKey}`;
    const existing = all.find((g) => g.id === id);
    if (existing) return existing;

    // Carry over pendingNextMonthMode from latest prior month if any
    const prior = all
      .filter((g) => g.customerId === customerId && g.monthKey < monthKey)
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))[0];
    const rules = await this.getBusinessRuleConfig();
    const now = new Date().toISOString();
    const created: GpgMonthlyStateRecord = {
      id,
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      customerName: cust.name,
      monthKey,
      activeMode: prior?.pendingNextMonthMode || prior?.activeMode || 'personal',
      qualifiedVolumeInr: 0,
      isQualified: false,
      bonusEarnedInr: 0,
      ruleVersion: rules.version,
      updatedAt: now,
    };
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('gpgMonthlyStates', 'readwrite');
      tx.objectStore('gpgMonthlyStates').put(created);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return created;
  }

  async requestGpgNextMonthSwitch(
    customerId: string,
    nextMode: 'personal' | 'team',
    currentMonthKey: string = new Date().toISOString().slice(0, 7)
  ): Promise<{ success: boolean; state?: GpgMonthlyStateRecord; error?: string }> {
    const state = await this.getOrInitGpgState(customerId, currentMonthKey);
    if (!state) return { success: false, error: 'Member not found.' };

    const now = new Date().toISOString();
    const updated: GpgMonthlyStateRecord = {
      ...state,
      // Current month activeMode & bonusEarnedInr remain untouched (no retroactive clawback!)
      pendingNextMonthMode: nextMode,
      switchRequestedAt: now,
      updatedAt: now,
    };
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('gpgMonthlyStates', 'readwrite');
      tx.objectStore('gpgMonthlyStates').put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('gpgMonthlyStates');
    return { success: true, state: updated };
  }

  async creditGpgQualificationVolume(params: {
    customerId: string;
    volumeInr: number;
    monthKey?: string;
    actor?: string;
  }): Promise<{ success: boolean; state?: GpgMonthlyStateRecord; error?: string }> {
    const monthKey = params.monthKey || new Date().toISOString().slice(0, 7);
    const state = await this.getOrInitGpgState(params.customerId, monthKey);
    if (!state) return { success: false, error: 'Member not found.' };
    const rules = await this.getBusinessRuleConfig();
    if (!rules.gpg.enabled) return { success: false, error: 'GPG module is disabled in Business Rules.' };

    const newVol = roundMoney(state.qualifiedVolumeInr + roundMoney(params.volumeInr));
    const qualified = newVol >= (rules.gpg.monthlyQualificationTargetInr || 0);
    let bonusEarned = state.bonusEarnedInr;
    if (qualified && bonusEarned <= 0) {
      bonusEarned =
        rules.gpg.calculationMethod === 'percentage'
          ? roundMoney((rules.packages.C.commissionPoolAllocation * (rules.gpg.bonusPercentOfCommissionPool || 0)) / 100)
          : roundMoney(rules.gpg.fixedMonthlyBonusInr || 0);
    }

    const updated: GpgMonthlyStateRecord = {
      ...state,
      qualifiedVolumeInr: newVol,
      isQualified: qualified,
      bonusEarnedInr: bonusEarned,
      ruleVersion: rules.version,
      updatedAt: new Date().toISOString(),
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('gpgMonthlyStates', 'readwrite');
      tx.objectStore('gpgMonthlyStates').put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('gpgMonthlyStates');
    return { success: true, state: updated };
  }

  // --------------------------------------------------------------------------
  // NON-EXPIRING TOKENS & CASH COUNTER VOUCHER REDEMPTION
  // --------------------------------------------------------------------------

  async getAllTokenWallets(): Promise<TokenWalletRecord[]> {
    return this.getAllFromStore<TokenWalletRecord>('tokenWallets');
  }

  async getAllTokenVouchers(): Promise<TokenVoucherRecord[]> {
    const rows = await this.getAllFromStore<TokenVoucherRecord>('tokenVouchers');
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Direct O(1) key lookup for a customer's token wallet (id === customerId), with safe cursor fallback.
   */
  async getTokenWalletByCustomer(customerId: string): Promise<TokenWalletRecord | null> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('tokenWallets')) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('tokenWallets', 'readonly');
      const store = tx.objectStore('tokenWallets');
      const req = store.get(customerId);
      req.onsuccess = () => {
        const direct = req.result as TokenWalletRecord | undefined;
        if (direct && direct.customerId === customerId) {
          resolve(direct);
          return;
        }
        const scanReq = store.openCursor();
        scanReq.onsuccess = () => {
          const cursor = scanReq.result;
          if (!cursor) {
            resolve(null);
            return;
          }
          const val = cursor.value as TokenWalletRecord;
          if (val.customerId === customerId) {
            resolve(val);
            return;
          }
          cursor.continue();
        };
        scanReq.onerror = () => reject(scanReq.error);
      };
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Read-only indexed lookup for a customer's token vouchers (uses existing by_customer index).
   */
  async getTokenVouchersByCustomer(customerId: string): Promise<TokenVoucherRecord[]> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains('tokenVouchers')) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('tokenVouchers', 'readonly');
      const store = tx.objectStore('tokenVouchers');
      const req = store.indexNames.contains('by_customer')
        ? store.index('by_customer').getAll(customerId)
        : store.getAll();
      req.onsuccess = () => {
        const rows: TokenVoucherRecord[] = req.result || [];
        const filtered = store.indexNames.contains('by_customer')
          ? rows
          : rows.filter((v) => v.customerId === customerId);
        resolve(filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async issueTokensToCustomer(params: {
    customerId: string;
    tokens: number;
    reason?: string;
    actor?: string;
  }): Promise<{ success: boolean; wallet?: TokenWalletRecord; error?: string }> {
    const cust = await this.getCustomer(params.customerId);
    if (!cust) return { success: false, error: 'Member not found.' };
    const amt = roundMoney(params.tokens);
    if (amt <= 0) return { success: false, error: 'Token amount must be positive.' };

    const wallets = await this.getAllTokenWallets();
    const existing = wallets.find((w) => w.customerId === cust.id);
    const now = new Date().toISOString();
    const updated: TokenWalletRecord = {
      id: cust.id,
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      customerName: cust.name,
      totalIssuedTokens: roundMoney((existing?.totalIssuedTokens || 0) + amt),
      totalRedeemedTokens: roundMoney(existing?.totalRedeemedTokens || 0),
      availableTokens: roundMoney((existing?.availableTokens || 0) + amt),
      updatedAt: now,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['tokenWallets', 'accountingAuditLogs'], 'readwrite');
      tx.objectStore('tokenWallets').put(updated);
      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'MEMBER_SETTLEMENT',
        actor: params.actor || 'Admin',
        entityId: cust.id,
        details: `Issued ${amt} non-expiring token(s) to ${cust.serialNumber}. Reason: ${params.reason || 'Commission Release'}`,
        amountInvolved: amt,
      } satisfies AccountingAuditLogRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('tokenWallets');
    return { success: true, wallet: updated };
  }

  async createTokenCashCounterVoucher(params: {
    customerId: string;
    tokensRequested: number;
  }): Promise<{ success: boolean; voucher?: TokenVoucherRecord; error?: string }> {
    const [wallets, existingVouchers, rules, cust] = await Promise.all([
      this.getAllTokenWallets(),
      this.getAllTokenVouchers(),
      this.getBusinessRuleConfig(),
      this.getCustomer(params.customerId),
    ]);
    if (!cust) return { success: false, error: 'Customer not found.' };
    const wallet = wallets.find((w) => w.customerId === params.customerId);
    const reqTokens = roundMoney(params.tokensRequested);
    if (reqTokens <= 0) return { success: false, error: 'Requested tokens must be greater than zero.' };

    const reservedPending = roundMoney(
      existingVouchers
        .filter((v) => v.customerId === params.customerId && v.status === 'pending_counter')
        .reduce((s, v) => s + v.tokensRequested, 0)
    );
    const redeemableBalance = roundMoney((wallet?.availableTokens || 0) - reservedPending);
    if (reqTokens > redeemableBalance + 0.001) {
      return {
        success: false,
        error: `Insufficient unreserved non-expiring token balance. Redeemable: ${redeemableBalance}, Requested: ${reqTokens}.`,
      };
    }

    const voucherCode = await this.generateSequentialDocumentNumber(
      'token_vouchers',
      `TKN-${new Date().getFullYear()}-`,
      existingVouchers.map((v) => v.voucherCode)
    );
    const inrPerToken = Math.max(0.01, Number(rules.token.inrPerToken) || 1);
    const now = new Date().toISOString();
    const voucher: TokenVoucherRecord = {
      id: `tv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      voucherCode,
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      customerName: cust.name,
      tokensRequested: reqTokens,
      inrPerToken,
      inrEquivalent: roundMoney(reqTokens * inrPerToken),
      status: 'pending_counter',
      createdAt: now,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('tokenVouchers', 'readwrite');
      tx.objectStore('tokenVouchers').put(voucher);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('tokenVouchers');
    return { success: true, voucher };
  }

  async redeemTokenVoucherAtCashCounter(params: {
    voucherCodeOrId: string;
    staffName: string;
    counterReference?: string;
  }): Promise<{ success: boolean; voucher?: TokenVoucherRecord; error?: string }> {
    const [vouchers, wallets] = await Promise.all([
      this.getAllTokenVouchers(),
      this.getAllTokenWallets(),
    ]);
    const clean = params.voucherCodeOrId.trim().toUpperCase();
    const voucher = vouchers.find((v) => v.id === params.voucherCodeOrId || v.voucherCode.toUpperCase() === clean);
    if (!voucher) return { success: false, error: `Token voucher "${params.voucherCodeOrId}" not found.` };
    if (voucher.status !== 'pending_counter') {
      return { success: false, error: `Voucher ${voucher.voucherCode} is already ${voucher.status}.` };
    }
    const wallet = wallets.find((w) => w.customerId === voucher.customerId);
    if (!wallet || wallet.availableTokens < voucher.tokensRequested - 0.001) {
      return { success: false, error: 'Insufficient token wallet balance at redemption.' };
    }

    const now = new Date().toISOString();
    const updatedVoucher: TokenVoucherRecord = {
      ...voucher,
      status: 'redeemed',
      redeemedAt: now,
      redeemedByStaff: params.staffName || 'Cash Counter',
      counterReference: params.counterReference?.trim() || `CASH-${Date.now().toString().slice(-5)}`,
    };
    const updatedWallet: TokenWalletRecord = {
      ...wallet,
      totalRedeemedTokens: roundMoney(wallet.totalRedeemedTokens + voucher.tokensRequested),
      availableTokens: roundMoney(Math.max(0, wallet.availableTokens - voucher.tokensRequested)),
      updatedAt: now,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['tokenVouchers', 'tokenWallets', 'accountingAuditLogs'], 'readwrite');
      tx.objectStore('tokenVouchers').put(updatedVoucher);
      tx.objectStore('tokenWallets').put(updatedWallet);
      tx.objectStore('accountingAuditLogs').put({
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        action: 'MEMBER_SETTLEMENT',
        actor: params.staffName || 'Cash Counter',
        entityId: updatedVoucher.id,
        details: `Redeemed Cash Counter Token Voucher ${updatedVoucher.voucherCode} (${updatedVoucher.tokensRequested} tokens / ${updatedVoucher.inrEquivalent}) for ${updatedVoucher.customerSerial}.`,
        amountInvolved: updatedVoucher.inrEquivalent,
      } satisfies AccountingAuditLogRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('tokenVouchers');
    notifyDbUpdated('tokenWallets');
    return { success: true, voucher: updatedVoucher };
  }

  // --------------------------------------------------------------------------
  // PACKAGE ENTITLEMENTS & QUOTAS (HISTORICAL RULE LOCK PER MEMBER)
  // --------------------------------------------------------------------------

  async getAllEntitlementLedgers(): Promise<EntitlementLedgerRecord[]> {
    return this.getAllFromStore<EntitlementLedgerRecord>('entitlementLedgers');
  }

  async ensureCustomerEntitlement(
    customerId: string,
    packageType?: CustomerCategory
  ): Promise<EntitlementLedgerRecord | null> {
    const cust = await this.getCustomer(customerId);
    if (!cust) return null;
    const targetPkg = packageType || cust.category || 'C';
    const id = `${cust.id}::${targetPkg}`;
    const existingList = await this.getAllEntitlementLedgers();
    const existing = existingList.find((e) => e.id === id);
    if (existing) {
      // Historical protection: once created for a member, NEVER overwrite existing limits when global rules later change!
      return existing;
    }

    const rules = await this.getBusinessRuleConfig();
    const pkgDef = rules.packages[targetPkg];
    const now = new Date().toISOString();
    const ledger: EntitlementLedgerRecord = {
      id,
      customerId: cust.id,
      customerSerial: cust.serialNumber,
      customerName: cust.name,
      packageType: targetPkg,
      ruleVersionLocked: rules.version,
      effectiveDateLocked: rules.effectiveDate,
      priceLockEnabled: Boolean(pkgDef.entitlementPriceLockEnabled),
      totalValueLimitNpr: roundMoney(pkgDef.entitlementMaxOrderValueNpr || 0),
      reservedValueNpr: 0,
      usedValueNpr: 0,
      skuQuotas: (pkgDef.entitlementProductQuotas || []).map((q) => ({
        productId: q.productId,
        productName: q.productName,
        sku: q.sku,
        variantKey: q.variantKey || 'ALL',
        isActive: q.isActive !== false,
        allowedQty: q.maxQuantity,
        reservedQty: 0,
        usedQty: 0,
        lockedUnitPrice: q.lockedUnitPrice,
      })),
      createdAt: now,
      updatedAt: now,
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('entitlementLedgers', 'readwrite');
      tx.objectStore('entitlementLedgers').put(ledger);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('entitlementLedgers');
    return ledger;
  }

  /**
   * Admin helper: updates a customer's Purchase Limit configuration (amount, quantity,
   * renewal period, and validity window) without altering existing used/reserved balances.
   */
  async saveCustomerEntitlementConfig(params: {
    customerId: string;
    packageType?: CustomerCategory;
    totalValueLimitNpr: number;
    maxTotalQuantity?: number;
    validFrom?: string;
    validUntil?: string;
    renewalPeriod?: 'monthly' | 'quarterly' | 'annual' | 'none';
  }): Promise<{ success: boolean; entitlement?: EntitlementLedgerRecord; error?: string }> {
    const cust = await this.getCustomer(params.customerId);
    if (!cust) return { success: false, error: 'Customer not found.' };
    const existing = await this.ensureCustomerEntitlement(cust.id, params.packageType || cust.category);
    if (!existing) return { success: false, error: 'Could not initialize customer purchase limit record.' };

    const updated: EntitlementLedgerRecord = {
      ...existing,
      totalValueLimitNpr: roundMoney(Math.max(0, Number(params.totalValueLimitNpr || 0))),
      maxTotalQuantity:
        params.maxTotalQuantity !== undefined && params.maxTotalQuantity > 0
          ? Math.floor(params.maxTotalQuantity)
          : undefined,
      validFrom: params.validFrom || undefined,
      validUntil: params.validUntil || undefined,
      renewalPeriod: params.renewalPeriod || existing.renewalPeriod,
      updatedAt: new Date().toISOString(),
    };

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('entitlementLedgers', 'readwrite');
      tx.objectStore('entitlementLedgers').put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('entitlementLedgers');
    return { success: true, entitlement: updated };
  }

  // --------------------------------------------------------------------------
  // CENTRAL ORDER LIFECYCLE & HARDENED PACKAGE LIMIT ENGINE:
  // PENDING (Trusted DB Price/GST + Atomic Limit Reservation + Audit Log) ->
  // ADMIN APPROVE (ORD-YYYYMMDD-NNN + Delta Limit Check + Audit Log) ->
  // MAIN ADMIN DISPATCH (Full / Partial Atomic Stock + Reserved->Used + Audit Log) ->
  // CLOSE REMAINDER (Releases only undispatched Reserved amount as 'Closed')
  // --------------------------------------------------------------------------

  private async withCustomerLimitLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
    const key = lockKey || '__global__';
    const prev = this.orderLimitLocks.get(key) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    const chained = prev.then(() => next);
    this.orderLimitLocks.set(key, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.orderLimitLocks.get(key) === chained) {
        this.orderLimitLocks.delete(key);
      }
    }
  }

  private buildLimitSnapshot(ent: EntitlementLedgerRecord | null | undefined): LimitBalanceSnapshot {
    const approved = roundMoney(Math.max(0, Number(ent?.totalValueLimitNpr || 0)));
    const used = roundMoney(Math.max(0, Number(ent?.usedValueNpr || 0)));
    const reserved = roundMoney(Math.max(0, Number(ent?.reservedValueNpr || 0)));
    const remaining = approved > 0 ? roundMoney(Math.max(0, approved - used - reserved)) : 0;
    const approvedQty =
      ent?.maxTotalQuantity !== undefined && ent.maxTotalQuantity > 0
        ? Math.floor(ent.maxTotalQuantity)
        : undefined;
    const usedQty = Math.max(0, Math.floor(Number(ent?.usedQuantity || 0)));
    const reservedQty = Math.max(0, Math.floor(Number(ent?.reservedQuantity || 0)));
    return {
      approved,
      used,
      reserved,
      remaining,
      approvedQty,
      usedQty,
      reservedQty,
    };
  }

  private createLimitAuditEntry(params: {
    action:
      | 'LIMIT_RESERVED'
      | 'LIMIT_ADJUSTED'
      | 'LIMIT_RELEASED'
      | 'LIMIT_DEDUCTED'
      | 'LIMIT_PARTIAL_DISPATCHED'
      | 'LIMIT_REMAINING_CLOSED';
    orderId: string;
    customerId: string;
    referenceId: string;
    actor: string;
    amountInvolved: number;
    previousLimitBalance: LimitBalanceSnapshot;
    newLimitBalance: LimitBalanceSnapshot;
    details: string;
    timestamp: string;
  }): AccountingAuditLogRecord {
    return {
      id: `lim-aud-${Date.now()}-${generateSecureHex(6)}`,
      timestamp: params.timestamp,
      action: params.action,
      actor: params.actor,
      entityId: params.orderId,
      orderId: params.orderId,
      customerId: params.customerId,
      referenceId: params.referenceId,
      amountInvolved: roundMoney(Math.max(0, Number(params.amountInvolved || 0))),
      previousLimitBalance: params.previousLimitBalance,
      newLimitBalance: params.newLimitBalance,
      details: params.details,
    };
  }

  private aggregateSkuQty(
    items: Array<{ productId?: string; sku?: string }>,
    qtySelector: (it: any) => number,
    quota: EntitlementSkuQuotaState
  ): number {
    return items
      .filter(
        (it) =>
          it.productId === quota.productId ||
          (Boolean(quota.sku) && Boolean(it.sku) && it.sku!.toLowerCase() === quota.sku!.toLowerCase())
      )
      .reduce((sum, it) => sum + Math.max(0, Number(qtySelector(it) || 0)), 0);
  }

  private resolveTrustedGstRate(
    prod: ClothingProduct,
    appSettings: { taxEnabled?: boolean; defaultVatPercent?: number }
  ): number {
    if (appSettings.taxEnabled === false) return 0;
    const prodRate = prod.gstRate;
    if (prodRate !== undefined && prodRate !== null && Number.isFinite(Number(prodRate)) && Number(prodRate) >= 0) {
      return Math.min(100, Number(prodRate));
    }
    const defaultRate = Number(appSettings.defaultVatPercent ?? 0);
    return Number.isFinite(defaultRate) && defaultRate >= 0 ? Math.min(100, defaultRate) : 0;
  }

  async submitPendingCentralOrder(
    orderDraft: Omit<CentralOrder, 'orderNumber' | 'status'> & { orderNumber?: string }
  ): Promise<{
    success: boolean;
    order?: CentralOrder;
    idempotentReplay?: boolean;
    error?: string;
  }> {
    if (!orderDraft.customerId || !String(orderDraft.customerId).trim()) {
      return { success: false, error: 'A valid customer account is required to place an order.' };
    }

    const cust = await this.getCustomer(orderDraft.customerId);
    if (!cust) {
      return { success: false, error: 'Customer account not found.' };
    }
    if (
      cust.isArchived ||
      cust.approvalStatus === 'rejected' ||
      cust.approvalStatus === 'pending' ||
      cust.status !== 'active'
    ) {
      return {
        success: false,
        error: `Account status "${cust.status}" (approval: "${cust.approvalStatus || 'pending'}") cannot place orders. Await approval or contact Administration.`,
      };
    }
    // Block explicitly unpaid accounts while preserving legacy active/approved accounts where paymentVerified is undefined
    if (cust.paymentVerified === false) {
      return {
        success: false,
        error: 'Package payment has not been verified yet. Orders cannot be placed until Admin verifies full payment.',
      };
    }

    return this.withCustomerLimitLock(cust.id, async () => {
      // Authoritative DB category rate & GST resolution (never trust client unitPrice, discount, GST, or totals)
      const appSettings = await this.getSettings();
      const allProducts = await this.getAllProducts();
      const resolvedPricingCategory: PricingCategoryKey = normalizePricingCategory(
        cust.pricingCategory || cust.customerCategory,
        cust.category || orderDraft.customerCategory,
        appSettings.packageCategoryMap
      );

      if (!Array.isArray(orderDraft.items) || orderDraft.items.length === 0) {
        return { success: false, error: 'Order must contain at least one valid catalog item.' };
      }

      const resolvedItems: typeof orderDraft.items = [];
      const qtyByProductId = new Map<string, number>();
      const valueByProductId = new Map<string, number>();
      let authoritativeSubtotal = 0;
      let authoritativeGstAmount = 0;

      for (const item of orderDraft.items) {
        const rawQty = Number(item.requestedQuantity);
        if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty <= 0) {
          return {
            success: false,
            error: `Invalid quantity (${String(item.requestedQuantity)}) for "${item.productName || item.sku || item.productId}". Quantity must be a positive whole number.`,
          };
        }

        const dbProd =
          allProducts.find((p) => p.id === item.productId) ||
          (item.sku
            ? allProducts.find((p) => p.sku && p.sku.toLowerCase() === item.sku.toLowerCase())
            : undefined);
        if (!dbProd) {
          return {
            success: false,
            error: `Product "${item.productName || item.sku || item.productId}" was not found in the trusted catalog and cannot be ordered.`,
          };
        }
        if (!dbProd.isActive) {
          return {
            success: false,
            error: `Product "${dbProd.name}" is currently inactive and cannot be ordered.`,
          };
        }

        const qty = rawQty;
        const aggQty = (qtyByProductId.get(dbProd.id) || 0) + qty;
        if (dbProd.maxOrderQuantity && dbProd.maxOrderQuantity > 0 && aggQty > dbProd.maxOrderQuantity) {
          return {
            success: false,
            error: `Order quantity (${aggQty} pcs) exceeds maximum allowed (${dbProd.maxOrderQuantity} pcs) for "${dbProd.name}".`,
          };
        }

        const rateInfo = resolveCustomerCategoryRate(dbProd, resolvedPricingCategory);
        const unitPrice = roundMoney(Math.max(0, Number(rateInfo.price || 0)));
        const lineTotal = roundMoney(unitPrice * qty);
        const aggValue = roundMoney((valueByProductId.get(dbProd.id) || 0) + lineTotal);
        if (dbProd.purchaseLimitCap && dbProd.purchaseLimitCap > 0 && aggValue > dbProd.purchaseLimitCap) {
          return {
            success: false,
            error: `Order value (₹${aggValue.toLocaleString('en-IN')}) exceeds product limit (₹${dbProd.purchaseLimitCap.toLocaleString('en-IN')}) for "${dbProd.name}".`,
          };
        }

        qtyByProductId.set(dbProd.id, aggQty);
        valueByProductId.set(dbProd.id, aggValue);

        const itemGstRate = this.resolveTrustedGstRate(dbProd, appSettings);
        const itemGst = roundMoney((lineTotal * itemGstRate) / 100);

        authoritativeSubtotal = roundMoney(authoritativeSubtotal + lineTotal);
        authoritativeGstAmount = roundMoney(authoritativeGstAmount + itemGst);

        resolvedItems.push({
          ...item,
          productId: dbProd.id,
          productName: dbProd.name,
          sku: item.sku || dbProd.sku,
          approvedQuantity: 0,
          billedQuantity: 0,
          unitPrice,
          lineTotal,
        });
      }

      const effectiveGstPct =
        authoritativeSubtotal > 0
          ? roundMoney((authoritativeGstAmount / authoritativeSubtotal) * 100)
          : appSettings.taxEnabled === false
          ? 0
          : Number(appSettings.defaultVatPercent || 0);
      const authoritativeGrandTotal = roundMoney(authoritativeSubtotal + authoritativeGstAmount);

      const totalOrderQty = resolvedItems.reduce(
        (sum, it) => sum + Math.max(0, Math.floor(Number(it.requestedQuantity || 0))),
        0
      );

      const entitlement = await this.ensureCustomerEntitlement(cust.id, cust.category);
      if (!entitlement) {
        return {
          success: false,
          error: 'Could not load approved package purchase limit for this customer.',
        };
      }

      const now = new Date().toISOString();
      const dayKey = now.slice(0, 10).replace(/-/g, '');
      const orderNumber =
        orderDraft.orderNumber ||
        (await this.generateSequentialDocumentNumber(`req_daily_${dayKey}`, `REQ-${dayKey}-`));

      const order: CentralOrder = {
        ...orderDraft,
        customerId: cust.id,
        userNumber: cust.serialNumber || orderDraft.userNumber,
        customerName: cust.name || orderDraft.customerName,
        customerCategory: cust.category || orderDraft.customerCategory,
        items: resolvedItems,
        subtotal: authoritativeSubtotal,
        gstPercent: effectiveGstPct,
        gstAmount: authoritativeGstAmount,
        grandTotal: authoritativeGrandTotal,
        orderNumber,
        status: 'Pending',
        submissionDate: orderDraft.submissionDate || now,
        entitlementReserved: true,
        entitlementReservedAmount: authoritativeGrandTotal,
        entitlementReservedQty: totalOrderQty,
        dispatchedAmount: 0,
        dispatchedQty: 0,
        auditTrail: [
          ...(orderDraft.auditTrail || []),
          {
            timestamp: now,
            action: 'Order Submitted (Pending Approval)',
            performedBy: cust.name || orderDraft.customerName,
            details: `Submitted wholesale request ${orderNumber} as Pending at authoritative ${resolvedPricingCategory.toUpperCase()} pricing (reserved ₹${authoritativeGrandTotal.toLocaleString('en-IN')} / ${totalOrderQty} pcs incl. trusted GST ${effectiveGstPct}%).`,
          },
        ],
      };

      // Atomically check idempotency + validate live limit + save Pending order + reserve limit + write audit log
      const db = await this.getDb();
      const txRes = await new Promise<{
        success: boolean;
        existingOrder?: CentralOrder;
        idempotentReplay?: boolean;
        error?: string;
      }>((resolve) => {
        const tx = db.transaction(
          ['centralOrders', 'entitlementLedgers', 'accountingAuditLogs'],
          'readwrite'
        );
        const ordStore = tx.objectStore('centralOrders');
        const entStore = tx.objectStore('entitlementLedgers');
        const auditStore = tx.objectStore('accountingAuditLogs');
        let resolvedEarly = false;

        const failAbort = (error: string) => {
          resolvedEarly = true;
          try {
            tx.abort();
          } catch {
            // ignore
          }
          resolve({ success: false, error });
        };

        const proceedWithEntitlement = () => {
          const getReq = entStore.get(entitlement.id);
          getReq.onsuccess = () => {
            const liveEnt = getReq.result as EntitlementLedgerRecord | undefined;
            if (!liveEnt) {
              failAbort('Approved package purchase limit record missing.');
              return;
            }
            const recheck = validatePurchaseLimits({
              entitlement: liveEnt,
              items: resolvedItems.map((it) => ({
                productId: it.productId,
                sku: it.sku,
                productName: it.productName,
                quantity: it.requestedQuantity,
                unitPrice: it.unitPrice,
              })),
              orderGrandTotal: authoritativeGrandTotal,
            });
            if (!recheck.allowed) {
              failAbort(recheck.reasons.join(' '));
              return;
            }
            const prevSnapshot = this.buildLimitSnapshot(liveEnt);
            const updatedEnt: EntitlementLedgerRecord = {
              ...liveEnt,
              reservedValueNpr: roundMoney(liveEnt.reservedValueNpr + authoritativeGrandTotal),
              reservedQuantity: (liveEnt.reservedQuantity || 0) + totalOrderQty,
              skuQuotas: liveEnt.skuQuotas.map((q) => {
                const matchedQty = this.aggregateSkuQty(
                  resolvedItems,
                  (it) => it.requestedQuantity,
                  q
                );
                return matchedQty > 0 ? { ...q, reservedQty: q.reservedQty + matchedQty } : q;
              }),
              updatedAt: now,
            };
            const nextSnapshot = this.buildLimitSnapshot(updatedEnt);
            entStore.put(updatedEnt);
            ordStore.put(order);
            auditStore.put(
              this.createLimitAuditEntry({
                action: 'LIMIT_RESERVED',
                orderId: order.id,
                customerId: cust.id,
                referenceId: order.orderNumber,
                actor: cust.serialNumber || cust.name || 'Customer',
                amountInvolved: authoritativeGrandTotal,
                previousLimitBalance: prevSnapshot,
                newLimitBalance: nextSnapshot,
                details: `Reserved ₹${authoritativeGrandTotal.toLocaleString('en-IN')} (${totalOrderQty} pcs) for Pending order ${order.orderNumber}.`,
                timestamp: now,
              })
            );
          };
          getReq.onerror = () => failAbort('Failed to lock purchase limit record.');
        };

        // 1. Check duplicate order.id
        const byIdReq = ordStore.get(order.id);
        byIdReq.onsuccess = () => {
          const existingById = byIdReq.result as CentralOrder | undefined;
          if (existingById) {
            resolvedEarly = true;
            resolve({ success: true, existingOrder: existingById, idempotentReplay: true });
            return;
          }
          // 2. Check duplicate idempotencyKey or explicit orderNumber
          const checkKey = order.idempotencyKey?.trim();
          const checkOrderNum = orderDraft.orderNumber?.trim();
          if (checkKey || checkOrderNum) {
            const allReq = ordStore.getAll();
            allReq.onsuccess = () => {
              const rows = (allReq.result || []) as CentralOrder[];
              const dup = rows.find(
                (r) =>
                  (checkKey && r.idempotencyKey === checkKey) ||
                  (checkOrderNum && r.orderNumber === checkOrderNum)
              );
              if (dup) {
                resolvedEarly = true;
                resolve({ success: true, existingOrder: dup, idempotentReplay: true });
                return;
              }
              proceedWithEntitlement();
            };
            allReq.onerror = () => failAbort('Failed to verify order idempotency.');
          } else {
            proceedWithEntitlement();
          }
        };
        byIdReq.onerror = () => failAbort('Failed to verify order uniqueness.');

        tx.oncomplete = () => {
          if (!resolvedEarly) resolve({ success: true });
        };
        tx.onerror = () => {
          if (!resolvedEarly) {
            resolve({ success: false, error: tx.error?.message || 'Failed to save pending order.' });
          }
        };
      });

      if (!txRes.success) {
        return { success: false, error: txRes.error };
      }
      if (txRes.idempotentReplay && txRes.existingOrder) {
        return { success: true, order: txRes.existingOrder, idempotentReplay: true };
      }

      notifyDbUpdated('centralOrders');
      notifyDbUpdated('entitlementLedgers');
      notifyDbUpdated('accountingAuditLogs');
      return { success: true, order };
    });
  }

  async customerCancelPendingOrder(
    orderId: string,
    customerId: string,
    reason?: string
  ): Promise<{ success: boolean; order?: CentralOrder; error?: string }> {
    if (!customerId || !String(customerId).trim()) {
      return { success: false, error: 'Unauthorized: Customer identity is required.' };
    }
    const preOrder = await this.getCentralOrder(orderId);
    if (!preOrder) return { success: false, error: 'Order not found.' };
    if (!preOrder.customerId || preOrder.customerId !== customerId) {
      return { success: false, error: 'Unauthorized: Order belongs to a different customer.' };
    }

    return this.withCustomerLimitLock(preOrder.customerId, async () => {
      const db = await this.getDb();
      const now = new Date().toISOString();
      const cancelReason = reason?.trim() || 'Cancelled by customer prior to approval';
      let resultOrder: CentralOrder | undefined;

      const txRes = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const tx = db.transaction(
          ['centralOrders', 'entitlementLedgers', 'accountingAuditLogs'],
          'readwrite'
        );
        const ordStore = tx.objectStore('centralOrders');
        const entStore = tx.objectStore('entitlementLedgers');
        const auditStore = tx.objectStore('accountingAuditLogs');
        let resolvedEarly = false;

        const failAbort = (error: string) => {
          resolvedEarly = true;
          try {
            tx.abort();
          } catch {
            // ignore
          }
          resolve({ success: false, error });
        };

        const ordReq = ordStore.get(orderId);
        ordReq.onsuccess = () => {
          const order = ordReq.result as CentralOrder | undefined;
          if (!order) {
            failAbort('Order not found.');
            return;
          }
          if (!order.customerId || order.customerId !== customerId) {
            failAbort('Unauthorized: Order belongs to a different customer.');
            return;
          }
          if (
            order.status !== 'Pending' &&
            order.status !== 'Pending Approval' &&
            order.status !== 'Submitted'
          ) {
            failAbort(
              `Order #${order.orderNumber} is already "${order.status}". Customers can only cancel while Pending before Admin approval.`
            );
            return;
          }

          const updated: CentralOrder = {
            ...order,
            status: 'Cancelled',
            entitlementReserved: false,
            entitlementReservedAmount: 0,
            entitlementReservedQty: 0,
            customerCancelReason: cancelReason,
            cancelledByCustomerAt: now,
            rejectionReason: cancelReason,
            auditTrail: [
              ...(order.auditTrail || []),
              {
                timestamp: now,
                action: 'Cancelled by Customer (Pending)',
                performedBy: order.userNumber || order.customerName,
                details: `Customer cancelled order while Pending (${cancelReason}). Any reserved purchase limit was released and zero stock deducted.`,
              },
            ],
          };

          if (order.entitlementReserved && !order.entitlementApplied && order.customerId) {
            const entId = `${order.customerId}::${order.customerCategory}`;
            const releaseAmount = roundMoney(
              order.entitlementReservedAmount !== undefined
                ? order.entitlementReservedAmount
                : order.grandTotal
            );
            const releaseQty =
              order.entitlementReservedQty !== undefined
                ? order.entitlementReservedQty
                : (order.items || []).reduce(
                    (s, it) => s + Math.max(0, Number(it.approvedQuantity || it.requestedQuantity || 0)),
                    0
                  );

            const entReq = entStore.get(entId);
            entReq.onsuccess = () => {
              const ent = entReq.result as EntitlementLedgerRecord | undefined;
              if (ent) {
                const prevSnapshot = this.buildLimitSnapshot(ent);
                const nextEnt: EntitlementLedgerRecord = {
                  ...ent,
                  reservedValueNpr: roundMoney(Math.max(0, ent.reservedValueNpr - releaseAmount)),
                  reservedQuantity: Math.max(0, (ent.reservedQuantity || 0) - releaseQty),
                  skuQuotas: ent.skuQuotas.map((q) => {
                    const matchedQty = this.aggregateSkuQty(
                      order.items || [],
                      (it) => it.approvedQuantity || it.requestedQuantity || 0,
                      q
                    );
                    return matchedQty > 0
                      ? { ...q, reservedQty: Math.max(0, q.reservedQty - matchedQty) }
                      : q;
                  }),
                  updatedAt: now,
                };
                entStore.put(nextEnt);
                auditStore.put(
                  this.createLimitAuditEntry({
                    action: 'LIMIT_RELEASED',
                    orderId: order.id,
                    customerId: order.customerId,
                    referenceId: order.orderNumber,
                    actor: order.userNumber || order.customerName,
                    amountInvolved: releaseAmount,
                    previousLimitBalance: prevSnapshot,
                    newLimitBalance: this.buildLimitSnapshot(nextEnt),
                    details: `Released ₹${releaseAmount.toLocaleString('en-IN')} (${releaseQty} pcs) after customer cancelled Pending order ${order.orderNumber}.`,
                    timestamp: now,
                  })
                );
              }
              resultOrder = updated;
              ordStore.put(updated);
            };
            entReq.onerror = () => failAbort('Failed to release purchase limit reservation.');
          } else {
            resultOrder = updated;
            ordStore.put(updated);
          }
        };
        ordReq.onerror = () => failAbort('Failed to load order.');

        tx.oncomplete = () => {
          if (!resolvedEarly) resolve({ success: true });
        };
        tx.onerror = () => {
          if (!resolvedEarly) {
            resolve({ success: false, error: tx.error?.message || 'Cancel transaction failed.' });
          }
        };
      });

      if (!txRes.success) return { success: false, error: txRes.error };
      notifyDbUpdated('centralOrders');
      notifyDbUpdated('entitlementLedgers');
      notifyDbUpdated('accountingAuditLogs');
      return { success: true, order: resultOrder };
    });
  }

  async adminCancelOrRejectOrder(params: {
    orderId: string;
    status: 'Rejected' | 'Cancelled';
    reason: string;
    actor?: string;
    roleLock?: 'main_admin' | string;
  }): Promise<{ success: boolean; order?: CentralOrder; error?: string }> {
    if (params.roleLock !== undefined && params.roleLock !== 'main_admin') {
      return {
        success: false,
        error: 'Unauthorized: Only Main Admin can reject, cancel, or close an order remainder.',
      };
    }

    const preOrder = await this.getCentralOrder(params.orderId);
    if (!preOrder) return { success: false, error: 'Order not found.' };

    return this.withCustomerLimitLock(preOrder.customerId || params.orderId, async () => {
      const db = await this.getDb();
      const now = new Date().toISOString();
      const reasonText = params.reason.trim() || `${params.status} by Admin`;
      const actorName = params.actor || 'Main Admin';
      let resultOrder: CentralOrder | undefined;

      const txRes = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const tx = db.transaction(
          ['centralOrders', 'entitlementLedgers', 'accountingAuditLogs'],
          'readwrite'
        );
        const ordStore = tx.objectStore('centralOrders');
        const entStore = tx.objectStore('entitlementLedgers');
        const auditStore = tx.objectStore('accountingAuditLogs');
        let resolvedEarly = false;

        const failAbort = (error: string) => {
          resolvedEarly = true;
          try {
            tx.abort();
          } catch {
            // ignore
          }
          resolve({ success: false, error });
        };

        const ordReq = ordStore.get(params.orderId);
        ordReq.onsuccess = () => {
          const order = ordReq.result as CentralOrder | undefined;
          if (!order) {
            failAbort('Order not found.');
            return;
          }

          const isPartialClose = order.status === 'Partially Dispatched';
          if (
            !isPartialClose &&
            (order.dispatchDeducted ||
              order.status === 'Dispatched' ||
              order.status === 'Billed' ||
              order.status === 'Completed' ||
              order.status === 'Cancelled' ||
              order.status === 'Rejected' ||
              order.status === 'Closed')
          ) {
            failAbort(
              `Orders in "${order.status}" status (${order.orderNumber}) cannot be rejected/cancelled.`
            );
            return;
          }

          const updated: CentralOrder = isPartialClose
            ? {
                ...order,
                status: 'Closed',
                entitlementApplied: true,
                entitlementReserved: false,
                entitlementReservedAmount: 0,
                entitlementReservedQty: 0,
                remainingClosedAt: now,
                remainingClosedReason: reasonText,
                auditTrail: [
                  ...(order.auditTrail || []),
                  {
                    timestamp: now,
                    action: 'Undispatched Remainder Closed by Admin',
                    performedBy: actorName,
                    details: `Closed undispatched remainder of ${order.orderNumber} (${reasonText}). Dispatched portion remains deducted; only remaining reserved limit was released.`,
                  },
                ],
              }
            : {
                ...order,
                status: params.status,
                entitlementReserved: false,
                entitlementReservedAmount: 0,
                entitlementReservedQty: 0,
                rejectionReason: reasonText,
                auditTrail: [
                  ...(order.auditTrail || []),
                  {
                    timestamp: now,
                    action: `Order ${params.status} by Admin`,
                    performedBy: actorName,
                    details: `${params.status}: ${reasonText}. Reserved purchase limit released.`,
                  },
                ],
              };

          if (order.entitlementReserved && !order.entitlementApplied && order.customerId) {
            const entId = `${order.customerId}::${order.customerCategory}`;
            const releaseAmount = roundMoney(
              order.entitlementReservedAmount !== undefined
                ? order.entitlementReservedAmount
                : order.grandTotal
            );
            const releaseQty =
              order.entitlementReservedQty !== undefined
                ? order.entitlementReservedQty
                : (order.items || []).reduce((s, it) => {
                    const remaining = Math.max(
                      0,
                      (it.approvedQuantity || it.requestedQuantity || 0) - (it.billedQuantity || 0)
                    );
                    return s + remaining;
                  }, 0);

            const entReq = entStore.get(entId);
            entReq.onsuccess = () => {
              const ent = entReq.result as EntitlementLedgerRecord | undefined;
              if (ent) {
                const prevSnapshot = this.buildLimitSnapshot(ent);
                const nextEnt: EntitlementLedgerRecord = {
                  ...ent,
                  reservedValueNpr: roundMoney(Math.max(0, ent.reservedValueNpr - releaseAmount)),
                  reservedQuantity: Math.max(0, (ent.reservedQuantity || 0) - releaseQty),
                  skuQuotas: ent.skuQuotas.map((q) => {
                    const matchedRemainingQty = this.aggregateSkuQty(
                      order.items || [],
                      (it) =>
                        Math.max(
                          0,
                          (it.approvedQuantity || it.requestedQuantity || 0) - (it.billedQuantity || 0)
                        ),
                      q
                    );
                    return matchedRemainingQty > 0
                      ? { ...q, reservedQty: Math.max(0, q.reservedQty - matchedRemainingQty) }
                      : q;
                  }),
                  updatedAt: now,
                };
                entStore.put(nextEnt);
                auditStore.put(
                  this.createLimitAuditEntry({
                    action: isPartialClose ? 'LIMIT_REMAINING_CLOSED' : 'LIMIT_RELEASED',
                    orderId: order.id,
                    customerId: order.customerId,
                    referenceId: order.orderNumber,
                    actor: actorName,
                    amountInvolved: releaseAmount,
                    previousLimitBalance: prevSnapshot,
                    newLimitBalance: this.buildLimitSnapshot(nextEnt),
                    details: isPartialClose
                      ? `Closed undispatched remainder of ${order.orderNumber}. Released ₹${releaseAmount.toLocaleString('en-IN')} (${releaseQty} pcs) from Reserved; already-dispatched ₹${roundMoney(order.dispatchedAmount || 0).toLocaleString('en-IN')} kept in Used.`
                      : `Released ₹${releaseAmount.toLocaleString('en-IN')} (${releaseQty} pcs) on Admin ${params.status} of ${order.orderNumber}.`,
                    timestamp: now,
                  })
                );
              }
              resultOrder = updated;
              ordStore.put(updated);
            };
            entReq.onerror = () => failAbort('Failed to release purchase limit reservation.');
          } else {
            resultOrder = updated;
            ordStore.put(updated);
          }
        };
        ordReq.onerror = () => failAbort('Failed to load order.');

        tx.oncomplete = () => {
          if (!resolvedEarly) resolve({ success: true });
        };
        tx.onerror = () => {
          if (!resolvedEarly) {
            resolve({ success: false, error: tx.error?.message || 'Admin cancel/reject failed.' });
          }
        };
      });

      if (!txRes.success) return { success: false, error: txRes.error };
      notifyDbUpdated('centralOrders');
      notifyDbUpdated('entitlementLedgers');
      notifyDbUpdated('accountingAuditLogs');
      return { success: true, order: resultOrder };
    });
  }

  async adminApproveCentralOrder(params: {
    orderId: string;
    items?: CentralOrderItem[];
    actor?: string;
    assignOfficialOrderNumber?: boolean;
    roleLock?: 'main_admin' | string;
  }): Promise<{ success: boolean; order?: CentralOrder; error?: string }> {
    if (params.roleLock !== undefined && params.roleLock !== 'main_admin') {
      return { success: false, error: 'Unauthorized: Only Main Admin can approve orders.' };
    }

    const preOrder = await this.getCentralOrder(params.orderId);
    if (!preOrder) return { success: false, error: 'Order not found.' };
    if (
      preOrder.status !== 'Pending' &&
      preOrder.status !== 'Pending Approval' &&
      preOrder.status !== 'Submitted'
    ) {
      return {
        success: false,
        error: `Only Pending orders can be approved (current: ${preOrder.status}).`,
      };
    }

    const appSettings = await this.getSettings();
    const officialOrderNumber =
      params.assignOfficialOrderNumber !== false && !/^ORD-\d{8}-\d{3,}$/.test(preOrder.orderNumber)
        ? await this.generateDailyOrderNumber(new Date())
        : preOrder.orderNumber;

    return this.withCustomerLimitLock(preOrder.customerId || params.orderId, async () => {
      const db = await this.getDb();
      const now = new Date().toISOString();
      const actor = params.actor || 'Main Admin';
      let resultOrder: CentralOrder | undefined;

      const txRes = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const tx = db.transaction(
          ['centralOrders', 'entitlementLedgers', 'accountingAuditLogs'],
          'readwrite'
        );
        const ordStore = tx.objectStore('centralOrders');
        const entStore = tx.objectStore('entitlementLedgers');
        const auditStore = tx.objectStore('accountingAuditLogs');
        let resolvedEarly = false;

        const failAbort = (error: string) => {
          resolvedEarly = true;
          try {
            tx.abort();
          } catch {
            // ignore
          }
          resolve({ success: false, error });
        };

        const ordReq = ordStore.get(params.orderId);
        ordReq.onsuccess = () => {
          const order = ordReq.result as CentralOrder | undefined;
          if (!order) {
            failAbort('Order not found.');
            return;
          }
          if (
            order.status !== 'Pending' &&
            order.status !== 'Pending Approval' &&
            order.status !== 'Submitted'
          ) {
            failAbort(`Only Pending orders can be approved (current: ${order.status}).`);
            return;
          }

          const rawItems =
            params.items ||
            order.items.map((it) => ({
              ...it,
              approvedQuantity: it.approvedQuantity || it.requestedQuantity,
            }));

          const finalItems: CentralOrderItem[] = [];
          for (const it of rawItems) {
            const approvedQty = Number(it.approvedQuantity || it.requestedQuantity || 0);
            if (!Number.isFinite(approvedQty) || !Number.isInteger(approvedQty) || approvedQty <= 0) {
              failAbort(`Invalid approved quantity for "${it.productName}".`);
              return;
            }
            const unitPrice = roundMoney(Math.max(0, Number(it.unitPrice || 0)));
            finalItems.push({
              ...it,
              approvedQuantity: approvedQty,
              unitPrice,
              lineTotal: roundMoney(approvedQty * unitPrice),
            });
          }

          const subtotal = roundMoney(finalItems.reduce((s, it) => s + it.lineTotal, 0));
          const gstPercent =
            order.gstPercent !== undefined && Number.isFinite(Number(order.gstPercent)) && Number(order.gstPercent) >= 0
              ? Number(order.gstPercent)
              : appSettings.taxEnabled === false
              ? 0
              : Number(appSettings.defaultVatPercent || 0);
          const gstAmount = roundMoney((subtotal * gstPercent) / 100);
          const grandTotal = roundMoney(subtotal + gstAmount);
          const totalApprovedQty = finalItems.reduce(
            (sum, it) => sum + Math.max(0, Number(it.approvedQuantity || 0)),
            0
          );

          const commitOrder = (hasEntitlement: boolean) => {
            const updatedOrder: CentralOrder = {
              ...order,
              orderNumber: officialOrderNumber,
              status: 'Approved',
              items: finalItems,
              subtotal,
              gstPercent,
              gstAmount,
              grandTotal,
              entitlementReserved: hasEntitlement,
              entitlementReservedAmount: hasEntitlement ? grandTotal : 0,
              entitlementReservedQty: hasEntitlement ? totalApprovedQty : 0,
              approvedByStaff: actor,
              approvedDate: now,
              auditTrail: [
                ...(order.auditTrail || []),
                {
                  timestamp: now,
                  action: 'Order Approved',
                  performedBy: actor,
                  details: `Approved by Main Admin and assigned sequential ID ${officialOrderNumber} (₹${grandTotal.toLocaleString('en-IN')} / ${totalApprovedQty} pcs). Ready for Main Admin Dispatch or Billing.`,
                },
              ],
            };
            resultOrder = updatedOrder;
            ordStore.put(updatedOrder);
          };

          if (order.customerId) {
            const entId = `${order.customerId}::${order.customerCategory}`;
            const entReq = entStore.get(entId);
            entReq.onsuccess = () => {
              const liveEnt = entReq.result as EntitlementLedgerRecord | undefined;
              if (!liveEnt) {
                commitOrder(false);
                return;
              }
              const prevAmt = order.entitlementReserved
                ? roundMoney(order.entitlementReservedAmount ?? order.grandTotal)
                : 0;
              const prevQty = order.entitlementReserved
                ? order.entitlementReservedQty ??
                  order.items.reduce((s, it) => s + (it.requestedQuantity || 0), 0)
                : 0;
              const amtDelta = roundMoney(grandTotal - prevAmt);
              const qtyDelta = totalApprovedQty - prevQty;

              // Validate any positive increase against customer's live Remaining Limit
              const prevSnapshot = this.buildLimitSnapshot(liveEnt);
              if (prevSnapshot.approved > 0 && amtDelta > prevSnapshot.remaining + 0.01) {
                failAbort(
                  `Approval adjustment increases order by ₹${amtDelta.toLocaleString('en-IN')}, exceeding remaining purchase limit (₹${prevSnapshot.remaining.toLocaleString('en-IN')}).`
                );
                return;
              }
              if (
                prevSnapshot.approvedQty !== undefined &&
                prevSnapshot.approvedQty > 0 &&
                qtyDelta > 0
              ) {
                const remQty = Math.max(
                  0,
                  prevSnapshot.approvedQty - (prevSnapshot.usedQty || 0) - (prevSnapshot.reservedQty || 0)
                );
                if (qtyDelta > remQty) {
                  failAbort(
                    `Approval adjustment increases quantity by ${qtyDelta} pcs, exceeding remaining quantity limit (${remQty} pcs).`
                  );
                  return;
                }
              }

              const updatedEntitlement: EntitlementLedgerRecord = {
                ...liveEnt,
                reservedValueNpr: roundMoney(Math.max(0, liveEnt.reservedValueNpr + amtDelta)),
                reservedQuantity: Math.max(0, (liveEnt.reservedQuantity || 0) + qtyDelta),
                skuQuotas: liveEnt.skuQuotas.map((q) => {
                  const prevSkuQty = order.entitlementReserved
                    ? this.aggregateSkuQty(order.items, (it) => it.requestedQuantity || 0, q)
                    : 0;
                  const nextSkuQty = this.aggregateSkuQty(
                    finalItems,
                    (it) => it.approvedQuantity || it.requestedQuantity || 0,
                    q
                  );
                  const delta = nextSkuQty - prevSkuQty;
                  return delta !== 0
                    ? { ...q, reservedQty: Math.max(0, q.reservedQty + delta) }
                    : q;
                }),
                updatedAt: now,
              };

              const nextSnapshot = this.buildLimitSnapshot(updatedEntitlement);
              entStore.put(updatedEntitlement);
              auditStore.put(
                this.createLimitAuditEntry({
                  action: order.entitlementReserved ? 'LIMIT_ADJUSTED' : 'LIMIT_RESERVED',
                  orderId: order.id,
                  customerId: order.customerId,
                  referenceId: officialOrderNumber,
                  actor,
                  amountInvolved: Math.abs(amtDelta),
                  previousLimitBalance: prevSnapshot,
                  newLimitBalance: nextSnapshot,
                  details: order.entitlementReserved
                    ? `Adjusted reservation on approval of ${officialOrderNumber}: ₹${prevAmt.toLocaleString('en-IN')} -> ₹${grandTotal.toLocaleString('en-IN')} (delta ₹${amtDelta.toLocaleString('en-IN')}, qty delta ${qtyDelta}).`
                    : `Reserved ₹${grandTotal.toLocaleString('en-IN')} (${totalApprovedQty} pcs) on approval of ${officialOrderNumber}.`,
                  timestamp: now,
                })
              );
              commitOrder(true);
            };
            entReq.onerror = () => failAbort('Failed to lock purchase limit record.');
          } else {
            commitOrder(false);
          }
        };
        ordReq.onerror = () => failAbort('Failed to load order.');

        tx.oncomplete = () => {
          if (!resolvedEarly) resolve({ success: true });
        };
        tx.onerror = () => {
          if (!resolvedEarly) {
            resolve({ success: false, error: tx.error?.message || 'Approval transaction failed.' });
          }
        };
      });

      if (!txRes.success) return { success: false, error: txRes.error };
      notifyDbUpdated('centralOrders');
      notifyDbUpdated('entitlementLedgers');
      notifyDbUpdated('accountingAuditLogs');
      return { success: true, order: resultOrder };
    });
  }

  /**
   * MAIN ADMIN DISPATCH (Full & Partial Dispatch):
   *  - Requires Main Admin authorization flag (roleLock === 'main_admin')
   *  - Idempotent: blocks repeated dispatch of completed/dispatched orders
   *  - Supports partialItems dispatch -> status 'Partially Dispatched', remainder stays Reserved
   *  - Atomically validates & deducts variant stock + StockMovement logs + Entitlement Reserved->Used + AccountingAuditLog
   */
  async adminDispatchCentralOrder(params: {
    orderId: string;
    roleLock: 'main_admin';
    staffName: string;
    counterId?: string;
    transporterName?: string;
    trackingNumber?: string;
    partialItems?: Array<{
      productId: string;
      variantId?: string;
      size?: string;
      color?: string;
      dispatchQuantity: number;
    }>;
  }): Promise<{ success: boolean; order?: CentralOrder; error?: string }> {
    if (params.roleLock !== 'main_admin') {
      return { success: false, error: 'Dispatch inventory deduction is locked to Main Admin only.' };
    }

    const preOrder = await this.getCentralOrder(params.orderId);
    if (!preOrder) return { success: false, error: 'Order not found.' };

    return this.withCustomerLimitLock(preOrder.customerId || params.orderId, async () => {
      const db = await this.getDb();
      const now = new Date().toISOString();
      const counterId = params.counterId || 'POS-MAIN-01';
      const transporter = params.transporterName?.trim() || 'ELEVA Express Cargo';
      const tracking = params.trackingNumber?.trim() || `BLT-${Date.now().toString().slice(-6)}`;
      const staffActor = params.staffName || 'Main Admin';

      let resultOrder: CentralOrder | undefined;

      const txRes = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const tx = db.transaction(
          ['centralOrders', 'products', 'stockMovements', 'entitlementLedgers', 'accountingAuditLogs'],
          'readwrite'
        );
        const orderStore = tx.objectStore('centralOrders');
        const prodStore = tx.objectStore('products');
        const movStore = tx.objectStore('stockMovements');
        const entStore = tx.objectStore('entitlementLedgers');
        const auditStore = tx.objectStore('accountingAuditLogs');
        let resolvedEarly = false;

        const failAbort = (error: string) => {
          resolvedEarly = true;
          try {
            tx.abort();
          } catch {
            // ignore
          }
          resolve({ success: false, error });
        };

        const orderReq = orderStore.get(params.orderId);
        orderReq.onsuccess = () => {
          const order = orderReq.result as CentralOrder | undefined;
          if (!order) {
            failAbort('Order not found.');
            return;
          }
          if (
            order.status === 'Cancelled' ||
            order.status === 'Rejected' ||
            order.status === 'Pending' ||
            order.status === 'Pending Approval' ||
            order.status === 'Submitted' ||
            order.status === 'Closed'
          ) {
            failAbort(
              `Order #${order.orderNumber} in "${order.status}" state must be Approved before Dispatch.`
            );
            return;
          }
          if (order.status === 'Dispatched' || order.status === 'Completed') {
            failAbort(`Order #${order.orderNumber} has already been dispatched.`);
            return;
          }

          const alreadyDeductedStock =
            order.status === 'Billed' ||
            (Boolean(order.dispatchDeducted) && order.status !== 'Partially Dispatched');

          // Build non-mutating dispatch plan per item
          const clonedItems: CentralOrderItem[] = (order.items || []).map((it) => ({ ...it }));
          const dispatchQtyPerItem: number[] = clonedItems.map((it) =>
            Math.max(0, (it.approvedQuantity || it.requestedQuantity || 0) - (it.billedQuantity || 0))
          );

          if (params.partialItems && params.partialItems.length > 0) {
            const matchedIndices = new Set<number>();
            for (let i = 0; i < clonedItems.length; i++) dispatchQtyPerItem[i] = 0;

            for (const reqPart of params.partialItems) {
              const rq = Number(reqPart.dispatchQuantity);
              if (!Number.isFinite(rq) || !Number.isInteger(rq) || rq < 0) {
                failAbort(`Invalid partial dispatch quantity for product "${reqPart.productId}".`);
                return;
              }
              if (rq === 0) continue;

              const idx = clonedItems.findIndex((it, i) => {
                if (matchedIndices.has(i)) return false;
                if (it.productId !== reqPart.productId) return false;
                if (reqPart.variantId && it.variantId) return it.variantId === reqPart.variantId;
                if (reqPart.size && reqPart.color) {
                  return (
                    it.size.toLowerCase() === reqPart.size.toLowerCase() &&
                    it.color.toLowerCase() === reqPart.color.toLowerCase()
                  );
                }
                return true;
              });
              if (idx === -1) {
                failAbort(`Partial dispatch item "${reqPart.productId}" does not match an available line on order #${order.orderNumber}.`);
                return;
              }
              const targetItem = clonedItems[idx];
              const maxRemaining = Math.max(
                0,
                (targetItem.approvedQuantity || targetItem.requestedQuantity || 0) -
                  (targetItem.billedQuantity || 0)
              );
              if (rq > maxRemaining) {
                failAbort(
                  `Cannot dispatch ${rq} pcs of "${targetItem.productName}" — only ${maxRemaining} pcs remaining.`
                );
                return;
              }
              matchedIndices.add(idx);
              dispatchQtyPerItem[idx] = rq;
            }
          }

          const totalDispatchQty = dispatchQtyPerItem.reduce((s, q) => s + q, 0);
          if (!alreadyDeductedStock && totalDispatchQty <= 0) {
            failAbort(`No remaining quantity to dispatch on order #${order.orderNumber}.`);
            return;
          }

          // Compute billed quantities and whether this dispatch completes the entire order
          let isFinalDispatch = true;
          let dispatchSubtotal = 0;
          for (let i = 0; i < clonedItems.length; i++) {
            const it = clonedItems[i];
            const approvedOrReq = it.approvedQuantity || it.requestedQuantity || 0;
            const dQty = alreadyDeductedStock ? 0 : dispatchQtyPerItem[i];
            const nextBilled = (it.billedQuantity || 0) + dQty;
            it.billedQuantity = alreadyDeductedStock ? (it.billedQuantity || approvedOrReq) : nextBilled;
            if (!alreadyDeductedStock && it.billedQuantity < approvedOrReq) {
              isFinalDispatch = false;
            }
            dispatchSubtotal = roundMoney(dispatchSubtotal + roundMoney(it.unitPrice * dQty));
          }

          const effectiveOrderGst =
            order.gstPercent !== undefined && Number.isFinite(Number(order.gstPercent))
              ? Number(order.gstPercent)
              : 0;
          const prevReservedAmt = order.entitlementReserved
            ? roundMoney(order.entitlementReservedAmount ?? order.grandTotal)
            : 0;
          const prevReservedQty = order.entitlementReserved
            ? Math.max(0, Number(order.entitlementReservedQty || 0))
            : 0;

          const effectiveDispatchQtyForLimit = alreadyDeductedStock
            ? clonedItems.reduce((s, it) => s + Math.max(0, it.billedQuantity || it.approvedQuantity || it.requestedQuantity || 0), 0)
            : totalDispatchQty;

          const rawDispatchAmount = alreadyDeductedStock
            ? roundMoney(order.grandTotal)
            : roundMoney(dispatchSubtotal + roundMoney((dispatchSubtotal * effectiveOrderGst) / 100));

          const dispatchAmount =
            isFinalDispatch && order.entitlementReserved && prevReservedAmt > 0
              ? prevReservedAmt
              : rawDispatchAmount;

          const reservedToClearAmt = order.entitlementReserved
            ? isFinalDispatch
              ? prevReservedAmt
              : roundMoney(Math.min(prevReservedAmt, dispatchAmount))
            : 0;
          const reservedToClearQty = order.entitlementReserved
            ? isFinalDispatch
              ? prevReservedQty
              : Math.min(prevReservedQty, effectiveDispatchQtyForLimit)
            : 0;

          const finalizeOrderAndEntitlement = () => {
            const entId = `${order.customerId}::${order.customerCategory}`;
            const entReq = entStore.get(entId);
            entReq.onsuccess = () => {
              const ent = entReq.result as EntitlementLedgerRecord | undefined;
              if (ent && !order.entitlementApplied) {
                const prevSnapshot = this.buildLimitSnapshot(ent);
                const nextEnt: EntitlementLedgerRecord = {
                  ...ent,
                  // Only clear Reserved when this order actually held a reservation!
                  reservedValueNpr: order.entitlementReserved
                    ? roundMoney(Math.max(0, ent.reservedValueNpr - reservedToClearAmt))
                    : ent.reservedValueNpr,
                  usedValueNpr: roundMoney(ent.usedValueNpr + dispatchAmount),
                  reservedQuantity: order.entitlementReserved
                    ? Math.max(0, (ent.reservedQuantity || 0) - reservedToClearQty)
                    : ent.reservedQuantity || 0,
                  usedQuantity: (ent.usedQuantity || 0) + effectiveDispatchQtyForLimit,
                  skuQuotas: ent.skuQuotas.map((q) => {
                    const matchedQty = this.aggregateSkuQty(
                      clonedItems.map((it, i) => ({
                        productId: it.productId,
                        sku: it.sku,
                        dQty: alreadyDeductedStock
                          ? it.billedQuantity || it.approvedQuantity || it.requestedQuantity || 0
                          : dispatchQtyPerItem[i],
                      })),
                      (it) => it.dQty,
                      q
                    );
                    if (matchedQty <= 0) return q;
                    return {
                      ...q,
                      reservedQty: order.entitlementReserved
                        ? Math.max(0, q.reservedQty - matchedQty)
                        : q.reservedQty,
                      usedQty: q.usedQty + matchedQty,
                    };
                  }),
                  updatedAt: now,
                };
                entStore.put(nextEnt);
                auditStore.put(
                  this.createLimitAuditEntry({
                    action: isFinalDispatch ? 'LIMIT_DEDUCTED' : 'LIMIT_PARTIAL_DISPATCHED',
                    orderId: order.id,
                    customerId: order.customerId,
                    referenceId: order.orderNumber,
                    actor: staffActor,
                    amountInvolved: dispatchAmount,
                    previousLimitBalance: prevSnapshot,
                    newLimitBalance: this.buildLimitSnapshot(nextEnt),
                    details: isFinalDispatch
                      ? `Dispatched ${order.orderNumber} (${effectiveDispatchQtyForLimit} pcs / ₹${dispatchAmount.toLocaleString('en-IN')}). Moved from Reserved to Used${alreadyDeductedStock ? ' (stock previously deducted on bill)' : ''}.`
                      : `Partially dispatched ${order.orderNumber} (${effectiveDispatchQtyForLimit} pcs / ₹${dispatchAmount.toLocaleString('en-IN')}). Remaining ₹${roundMoney(Math.max(0, prevReservedAmt - reservedToClearAmt)).toLocaleString('en-IN')} stays Reserved.`,
                    timestamp: now,
                  })
                );
              }

              const nextReservedAmt = isFinalDispatch
                ? 0
                : roundMoney(Math.max(0, prevReservedAmt - reservedToClearAmt));
              const nextReservedQty = isFinalDispatch
                ? 0
                : Math.max(0, prevReservedQty - reservedToClearQty);

              const updated: CentralOrder = {
                ...order,
                items: clonedItems,
                status: isFinalDispatch ? 'Dispatched' : 'Partially Dispatched',
                dispatchDeducted: true,
                dispatchDeductedAt: order.dispatchDeductedAt || now,
                entitlementApplied: isFinalDispatch,
                entitlementReserved: isFinalDispatch ? false : Boolean(order.entitlementReserved),
                entitlementReservedAmount: nextReservedAmt,
                entitlementReservedQty: nextReservedQty,
                dispatchedAmount: roundMoney((order.dispatchedAmount || 0) + dispatchAmount),
                dispatchedQty: (order.dispatchedQty || 0) + effectiveDispatchQtyForLimit,
                digitalBillIssuedAt: order.digitalBillIssuedAt || now,
                dispatchedDate: now,
                transporterName: transporter,
                trackingNumber: tracking,
                auditTrail: [
                  ...(order.auditTrail || []),
                  {
                    timestamp: now,
                    action: isFinalDispatch
                      ? 'Main Admin Dispatch Executed'
                      : 'Main Admin Partial Dispatch Executed',
                    performedBy: staffActor,
                    counterId,
                    details: `${
                      alreadyDeductedStock
                        ? 'Dispatched (stock already deducted on prior bill)'
                        : `${isFinalDispatch ? 'Dispatched' : 'Partially dispatched'} ${effectiveDispatchQtyForLimit} pcs (₹${dispatchAmount.toLocaleString('en-IN')}) & atomically deducted variant stock + customer purchase limit`
                    } via ${transporter} (${tracking}).${
                      isFinalDispatch
                        ? ' Digital bill issued to customer portal.'
                        : ` Remaining ₹${nextReservedAmt.toLocaleString('en-IN')} (${nextReservedQty} pcs) remains reserved.`
                    }`,
                  },
                ],
              };
              resultOrder = updated;
              orderStore.put(updated);
            };
            entReq.onerror = () => failAbort('Failed to update customer purchase limit on dispatch.');
          };

          if (alreadyDeductedStock) {
            finalizeOrderAndEntitlement();
            return;
          }

          // Read required products sequentially/via callback counter inside IDB tx (no Promise.all)
          const indicesToDeduct = dispatchQtyPerItem
            .map((q, idx) => (q > 0 ? idx : -1))
            .filter((idx) => idx >= 0);
          const fetched = new Map<string, ClothingProduct | undefined>();
          const uniqueProdIds = Array.from(
            new Set(indicesToDeduct.map((idx) => clonedItems[idx].productId))
          );

          let remainingReads = uniqueProdIds.length;
          if (remainingReads === 0) {
            finalizeOrderAndEntitlement();
            return;
          }

          const processStockDeductions = () => {
            const updatedProds = new Map<string, ClothingProduct>();
            for (const i of indicesToDeduct) {
              const item = clonedItems[i];
              const deductQty = dispatchQtyPerItem[i];
              const prod = updatedProds.get(item.productId) || fetched.get(item.productId);
              if (!prod) {
                failAbort(`Product "${item.productName}" missing from inventory.`);
                return;
              }
              let vIdx = item.variantId ? prod.variants.findIndex((v) => v.id === item.variantId) : -1;
              if (vIdx === -1) {
                vIdx = prod.variants.findIndex(
                  (v) =>
                    v.size.toLowerCase() === item.size.toLowerCase() &&
                    v.color.toLowerCase() === item.color.toLowerCase()
                );
              }
              if (vIdx === -1 && prod.variants.length > 0) vIdx = 0;
              if (vIdx === -1) {
                failAbort(`Variant not found for "${prod.name}".`);
                return;
              }
              const variant = prod.variants[vIdx];
              if (variant.stock < deductQty) {
                failAbort(
                  `Insufficient stock on Dispatch for "${prod.name}" (${variant.size}/${variant.color}): available ${variant.stock}, needed ${deductQty}.`
                );
                return;
              }
              const updatedVariants = [...prod.variants];
              updatedVariants[vIdx] = { ...variant, stock: variant.stock - deductQty };
              updatedProds.set(prod.id, {
                ...prod,
                variants: updatedVariants,
                totalStock: updatedVariants.reduce((s, v) => s + v.stock, 0),
                updatedAt: now,
              });
              movStore.put({
                id: `mov-${Date.now()}-${i}-${generateSecureHex(4)}`,
                productId: prod.id,
                variantId: variant.id,
                productName: prod.name,
                sku: variant.sku,
                size: variant.size,
                color: variant.color,
                type: 'order_billing',
                quantityDelta: -deductQty,
                stockBefore: variant.stock,
                stockAfter: variant.stock - deductQty,
                referenceId: order.orderNumber,
                reason: `${isFinalDispatch ? 'Main Admin Dispatch' : 'Main Admin Partial Dispatch'} #${order.orderNumber} (${order.userNumber})`,
                timestamp: now,
                billingCounterId: counterId,
                performedBy: staffActor,
              } satisfies StockMovement);
            }
            for (const p of updatedProds.values()) prodStore.put(p);
            finalizeOrderAndEntitlement();
          };

          for (const pid of uniqueProdIds) {
            const pReq = prodStore.get(pid);
            pReq.onsuccess = () => {
              fetched.set(pid, pReq.result as ClothingProduct | undefined);
              remainingReads -= 1;
              if (remainingReads === 0 && !resolvedEarly) {
                processStockDeductions();
              }
            };
            pReq.onerror = () => {
              if (!resolvedEarly) {
                failAbort('Database read failed during Dispatch stock deduction.');
              }
            };
          }
        };
        orderReq.onerror = () => failAbort('Failed to read order for dispatch.');

        tx.oncomplete = () => {
          if (!resolvedEarly) resolve({ success: true });
        };
        tx.onerror = () => {
          if (!resolvedEarly) {
            resolve({ success: false, error: tx.error?.message || 'Dispatch transaction failed.' });
          }
        };
      });

      if (!txRes.success) return { success: false, error: txRes.error };
      notifyDbUpdated('centralOrders');
      notifyDbUpdated('products');
      notifyDbUpdated('entitlementLedgers');
      notifyDbUpdated('accountingAuditLogs');
      return { success: true, order: resultOrder };
    });
  }

  async markOrderDigitalBillSeen(orderId: string): Promise<void> {
    const order = await this.getCentralOrder(orderId);
    if (!order || order.digitalBillSeenAt) return;
    await this.saveCentralOrder({
      ...order,
      digitalBillSeenAt: new Date().toISOString(),
    });
    notifyDbUpdated('centralOrders');
  }

  // --------------------------------------------------------------------------
  // TRADE INQUIRIES PERSISTENCE (STORE PORTAL NEWS & CONTACT)
  // --------------------------------------------------------------------------

  async getAllTradeInquiries(): Promise<TradeInquiryRecord[]> {
    const rows = await this.getAllFromStore<TradeInquiryRecord>('tradeInquiries');
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveTradeInquiry(params: {
    businessName: string;
    contactName: string;
    phone: string;
    email?: string;
    city: string;
    message: string;
  }): Promise<{ success: boolean; inquiry?: TradeInquiryRecord; error?: string }> {
    if (!params.businessName.trim() || !params.contactName.trim() || !params.phone.trim()) {
      return { success: false, error: 'Business name, contact person, and phone are required.' };
    }
    const existing = await this.getAllTradeInquiries();
    const inqNumber = await this.generateSequentialDocumentNumber(
      'trade_inquiries',
      `INQ-${new Date().getFullYear()}-`,
      existing.map((i) => i.inquiryNumber)
    );
    const inquiry: TradeInquiryRecord = {
      id: `inq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      inquiryNumber: inqNumber,
      businessName: params.businessName.trim(),
      contactName: params.contactName.trim(),
      phone: params.phone.trim(),
      email: (params.email || '').trim(),
      city: params.city.trim(),
      message: params.message.trim(),
      status: 'new',
      createdAt: new Date().toISOString(),
    };
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('tradeInquiries', 'readwrite');
      tx.objectStore('tradeInquiries').put(inquiry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDbUpdated('tradeInquiries');
    return { success: true, inquiry };
  }
}

export function roundMoney(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeAccountingSummary(input: {
  allocations: PackageAllocationRecord[];
  commissions: AccountingCommissionRecord[];
  settlements: AccountingSettlementRecord[];
  expenses: WholesaleExpense[];
  customers: WholesaleCustomer[];
}): {
  metrics: AccountingDashboardMetrics;
  memberPayables: MemberPayableSummary[];
} {
  const { allocations, commissions, settlements, expenses, customers } = input;

  const totalPackageSales = roundMoney(allocations.reduce((s, a) => s + (Number(a.basePriceBeforeGst) || 0), 0));
  const totalGst = roundMoney(allocations.reduce((s, a) => s + (Number(a.gstAmount) || 0), 0));
  const productStockCost = roundMoney(allocations.reduce((s, a) => s + (Number(a.stockCostAllocation) || 0), 0));
  const totalCommissionPool = roundMoney(
    allocations.reduce((s, a) => s + (Number(a.commissionPoolAllocation) || 0), 0)
  );
  const companyProfitAllocation = roundMoney(
    allocations.reduce((s, a) => s + (Number(a.companyProfitAllocation) || 0), 0)
  );

  const rapidMoneyPaid = roundMoney(
    commissions
      .filter((c) => c.commissionType === 'rapid_money')
      .reduce((s, c) => s + (Number(c.grossAmount) || 0), 0)
  );

  const grossMatrixCommission = roundMoney(
    commissions
      .filter((c) => c.commissionType === 'matrix')
      .reduce((s, c) => s + (Number(c.grossAmount) || 0), 0)
  );

  const remainingCommissionPool = roundMoney(totalCommissionPool - rapidMoneyPaid - grossMatrixCommission);

  const totalGovDeduction = roundMoney(
    commissions.reduce((s, c) => s + (Number(c.govDeductionAmount) || 0), 0)
  );

  const memberNetPayable = roundMoney(
    commissions.reduce((s, c) => s + (Number(c.netPayableAmount) || 0), 0)
  );

  const govDeductionRemitted = roundMoney(
    settlements
      .filter((s) => s.targetType === 'gov_deduction_tax')
      .reduce((s, r) => s + (Number(r.amount) || 0), 0)
  );
  const govGstRemitted = roundMoney(
    settlements
      .filter((s) => s.targetType === 'gov_gst_remittance')
      .reduce((s, r) => s + (Number(r.amount) || 0), 0)
  );
  const govTaxPayable = roundMoney(Math.max(0, totalGovDeduction - govDeductionRemitted));

  const memberSettledTotal = roundMoney(
    settlements
      .filter((s) => s.targetType === 'member_payable')
      .reduce((s, r) => s + (Number(r.amount) || 0), 0)
  );

  const operatingExpenses = roundMoney(expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const actualNetProfit = roundMoney(companyProfitAllocation - operatingExpenses);

  const memberPendingTotal = roundMoney(Math.max(0, memberNetPayable - memberSettledTotal));
  const pendingPayments = roundMoney(memberPendingTotal + govTaxPayable);
  const completedPayments = roundMoney(memberSettledTotal + govDeductionRemitted + govGstRemitted);

  const custMap = new Map(customers.map((c) => [c.id, c]));
  const payableMap = new Map<string, MemberPayableSummary>();

  for (const c of commissions) {
    const cust = custMap.get(c.recipientCustomerId);
    const prev = payableMap.get(c.recipientCustomerId) || {
      customerId: c.recipientCustomerId,
      customerSerial: cust?.serialNumber || c.recipientCustomerSerial,
      customerName: cust?.name || c.recipientCustomerName,
      category: cust?.category || 'C',
      customerStatus: cust ? (cust.isArchived ? 'archived' : cust.approvalStatus || cust.status) : 'active',
      rapidMoneyGross: 0,
      matrixGross: 0,
      totalGross: 0,
      govDeductionTotal: 0,
      netPayableTotal: 0,
      settledTotal: 0,
      pendingPayable: 0,
      commissionCount: 0,
      hasReceivedRapidMoney: false,
    };

    if (c.commissionType === 'rapid_money') {
      prev.rapidMoneyGross = roundMoney(prev.rapidMoneyGross + c.grossAmount);
      prev.hasReceivedRapidMoney = true;
    } else {
      prev.matrixGross = roundMoney(prev.matrixGross + c.grossAmount);
    }
    prev.totalGross = roundMoney(prev.rapidMoneyGross + prev.matrixGross);
    prev.govDeductionTotal = roundMoney(prev.govDeductionTotal + c.govDeductionAmount);
    prev.netPayableTotal = roundMoney(prev.netPayableTotal + c.netPayableAmount);
    prev.settledTotal = roundMoney(prev.settledTotal + (Number(c.settledAmount) || 0));
    prev.pendingPayable = roundMoney(Math.max(0, prev.netPayableTotal - prev.settledTotal));
    prev.commissionCount += 1;
    payableMap.set(c.recipientCustomerId, prev);
  }

  return {
    metrics: {
      totalPackageCount: allocations.length,
      totalPackageSales,
      totalGst,
      productStockCost,
      totalCommissionPool,
      rapidMoneyPaid,
      remainingCommissionPool,
      grossMatrixCommission,
      totalGovDeduction,
      govTaxPayable,
      govGstCollected: totalGst,
      govGstRemitted,
      memberNetPayable,
      companyProfitAllocation,
      operatingExpenses,
      actualNetProfit,
      pendingPayments,
      completedPayments,
    },
    memberPayables: Array.from(payableMap.values()).sort((a, b) => b.pendingPayable - a.pendingPayable),
  };
}

export function computeNextSerialPreview(
  category: CustomerCategory,
  counters: SerialCounterRecord[],
  customers: WholesaleCustomer[],
  serialUsers: SerialUserAccount[]
): string {
  const counter = counters.find((c) => c.category === category);
  let maxExisting = counter && typeof counter.lastNumber === 'number' ? counter.lastNumber : 0;
  const prefix = `${category}-`;
  for (const c of customers) {
    if (c.serialNumber && c.serialNumber.startsWith(prefix)) {
      const numPart = parseInt(c.serialNumber.slice(prefix.length), 10);
      if (!isNaN(numPart) && numPart > maxExisting) {
        maxExisting = numPart;
      }
    }
  }
  for (const u of serialUsers) {
    if (u.userNumber && u.userNumber.startsWith(prefix)) {
      const numPart = parseInt(u.userNumber.slice(prefix.length), 10);
      if (!isNaN(numPart) && numPart > maxExisting) {
        maxExisting = numPart;
      }
    }
  }
  return formatSerialNumber(category, maxExisting + 1);
}

export function resolveEffectiveCommissionSnapshot(
  targetDate: string,
  activeCfg: CommissionRuleConfig | null,
  history: CommissionConfigHistoryRecord[]
): CommissionRuleConfig | null {
  const eligible = [...history]
    .filter((h) => h.effectiveDate <= targetDate && Boolean(h.snapshotConfig))
    .sort((a, b) => {
      if (b.effectiveDate !== a.effectiveDate) {
        return b.effectiveDate.localeCompare(a.effectiveDate);
      }
      if (b.version !== a.version) {
        return b.version - a.version;
      }
      return b.changedAt.localeCompare(a.changedAt);
    });
  if (eligible.length > 0) {
    return eligible[0].snapshotConfig;
  }
  if (activeCfg && activeCfg.effectiveDate <= targetDate) {
    return activeCfg;
  }
  return activeCfg;
}

export function previewCommissionConfig(cfg: CommissionRuleConfig): CommissionConfigPreviewResult {
  const packageBase = roundMoney(cfg.packageBaseAmount || 0);
  const poolTotal = roundMoney(cfg.commissionPoolAmount || 0);
  const govPct = roundMoney(cfg.govDeductionPercent || 0);
  const warnings: string[] = [];

  const getBaseAmount = (rule: CommissionRuleItem): number => {
    if (rule.calculationBase === 'commission_pool') return poolTotal;
    if (rule.calculationBase === 'gross_sale') return roundMoney(packageBase * 1.12);
    if (rule.calculationBase === 'custom_base') return roundMoney(rule.customBaseAmount || 0);
    return packageBase;
  };

  const payableCategories = new Set<CommissionRuleCategory>(['rapid_money', 'level']);

  const lines: CommissionRulePreviewLine[] = (cfg.rules || []).map((rule) => {
    const baseAmount = getBaseAmount(rule);
    const isPayableInLedger = payableCategories.has(rule.category);
    let unavailableReason: string | undefined;

    if (!isPayableInLedger) {
      if (rule.category === 'rank') {
        unavailableReason = 'Unavailable in auto-ledger: Member rank tiers are not configured on customer profiles.';
      } else if (rule.category === 'gpg') {
        unavailableReason = 'Unavailable in auto-ledger: GPG bonus distribution recipient formula is not configured.';
      } else if (rule.category === 'branch') {
        unavailableReason = 'Unavailable in auto-ledger: Branch override distribution formula is not configured.';
      } else if (rule.category === 'expense_deduction') {
        unavailableReason = 'Unavailable in auto-ledger: Expense deduction against commissions is not active.';
      } else {
        unavailableReason = 'Gating / informational rule — excluded from payable pool distribution.';
      }
    }

    let expectedAmount = 0;
    if (rule.isEnabled && isPayableInLedger) {
      if (rule.allowCombinedMode) {
        expectedAmount = roundMoney((baseAmount * (Number(rule.percentage) || 0)) / 100 + (Number(rule.fixedAmount) || 0));
      } else if (rule.calculationMethod === 'percentage') {
        expectedAmount = roundMoney((baseAmount * (Number(rule.percentage) || 0)) / 100);
      } else {
        expectedAmount = roundMoney(Number(rule.fixedAmount) || 0);
      }
    }
    const countsAgainstPool = rule.isEnabled && isPayableInLedger;
    return {
      ruleId: rule.id,
      code: rule.code,
      name: rule.name,
      category: rule.category,
      calculationMethod: rule.calculationMethod,
      allowCombinedMode: Boolean(rule.allowCombinedMode),
      calculationBase: rule.calculationBase,
      baseAmount,
      percentage: roundMoney(rule.percentage || 0),
      fixedAmount: roundMoney(rule.fixedAmount || 0),
      expectedAmount,
      isEnabled: rule.isEnabled,
      countsAgainstPool,
      isPayableInLedger,
      unavailableReason,
    };
  });

  const totalAllocatedAmount = roundMoney(
    lines.filter((l) => l.countsAgainstPool).reduce((sum, l) => sum + l.expectedAmount, 0)
  );
  const remainingCommissionPool = roundMoney(poolTotal - totalAllocatedAmount);
  const differenceOrUnallocatedAmount = remainingCommissionPool;
  const exceedsPool = totalAllocatedAmount > poolTotal + 0.01;

  const matrixGrossEstimate = roundMoney(
    lines
      .filter((l) => l.countsAgainstPool && l.category === 'level')
      .reduce((sum, l) => sum + l.expectedAmount, 0)
  );
  const govDeductionEstimate = roundMoney((matrixGrossEstimate * govPct) / 100);
  const netPayableEstimate = roundMoney(totalAllocatedAmount - govDeductionEstimate);

  if (exceedsPool) {
    warnings.push(
      `Total allocated payouts (${totalAllocatedAmount}) exceed the Commission Pool (${poolTotal}) by ${roundMoney(
        totalAllocatedAmount - poolTotal
      )}.`
    );
  }
  if (cfg.govDeductionPercent < 0 || cfg.govDeductionPercent > 100) {
    warnings.push('Government deduction percentage should remain between 0% and 100%.');
  }
  if ((cfg.gpgPercentage || 0) > 0 || (cfg.gpgFixedAmount || 0) > 0) {
    warnings.push('GPG bonus parameters are informational only and excluded from automated ledger execution.');
  }
  if ((cfg.expenseDeductionPercent || 0) > 0) {
    warnings.push('Expense deduction (%) is informational only and not deducted during automated matrix ledger distribution.');
  }
  if (cfg.branchDistributionMode && cfg.branchDistributionMode !== 'upline_chain') {
    warnings.push(`Branch mode "${cfg.branchDistributionMode}" is unavailable in automated ledger execution; actual payouts execute via Upline Placement Chain.`);
  }
  for (const l of lines) {
    if (l.isEnabled && !l.isPayableInLedger && (l.percentage > 0 || l.fixedAmount > 0)) {
      warnings.push(`${l.name} (${l.code}) is marked unavailable in auto-ledger and excluded from payable total.`);
    }
  }

  return {
    packageBaseAmount: packageBase,
    commissionPoolAmount: poolTotal,
    lines,
    totalAllocatedAmount,
    remainingCommissionPool,
    differenceOrUnallocatedAmount,
    exceedsPool,
    warnings,
    govDeductionEstimate,
    netPayableEstimate,
  };
}

export const clothingDb = new ClothingDatabase(resolveActiveIndexedDbName(), DB_VERSION, {
  cleanTestMode: isCleanTestModeEnabled(),
});
