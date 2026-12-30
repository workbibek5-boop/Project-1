/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  ClothingProduct,
  ProductVariant,
  CashSale,
  PurchaseRecord,
  StockMovement,
  AppSettings,
  WholesaleCustomer,
  WholesaleSupplier,
  WholesaleExpense,
  WholesaleCategory,
  SerialUserAccount,
  CentralOrder,
  BillingCounter,
  CustomerCategory,
  SerialCounterRecord,
  SupplierPaymentRecord,
  CustomerAdvanceRecord,
  BackupValidationResult,
  RestoreBackupOptions,
  AccountingSettings,
  PackageAllocationRecord,
  MatrixPlacementNode,
  AccountingCommissionRecord,
  AccountingSettlementRecord,
  AccountingSettlementTarget,
  AccountingAuditLogRecord,
  AccountingDashboardMetrics,
  MemberPayableSummary,
  MatrixTreeConfig,
  MatrixPlacementHistoryRecord,
  CommissionRuleConfig,
  CommissionConfigPreviewResult,
  CommissionConfigHistoryRecord,
  AccountStatus,
  BusinessRuleConfig,
  BusinessRuleHistoryRecord,
  BinaryTreeNode,
  BinaryMatchLogRecord,
  CommissionAdjustmentRecord,
  GpgMonthlyStateRecord,
  TokenWalletRecord,
  TokenVoucherRecord,
  EntitlementLedgerRecord,
  TradeInquiryRecord,
  CentralOrderItem,
  computeAccountingSummary,
  clothingDb,
} from '../db/indexedDb';
import { createDefaultBusinessRuleConfig } from '../utils/businessEngine';
import { INITIAL_CLOTHING_PRODUCTS } from '../data/clothingSeed';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { safeStorage } from '../utils/safeStorage';
import { getCleanTestAppSettings, isCleanTestModeEnabled } from '../config/cleanTestConfig';

export interface BusinessMetrics {
  totalInventoryPieces: number;
  totalInventoryCostValuation: number;
  totalInventoryRetailValuation: number;
  lowStockCount: number;
  todaySalesCount: number;
  todaySalesTotal: number;
  todayExpensesTotal: number;
  todayGrossProfit: number;
  todayNetProfit: number;
  totalSupplierPayable: number;
  totalCustomerAdvances: number;
  todayCashCollected: number;
}

interface ClothingWholesaleContextType {
  // Database & Offline status
  isOnline: boolean;
  isDbReady: boolean;
  isAdminDataLoaded: boolean;
  dbError: string | null;

  // Data collections
  products: ClothingProduct[];
  sales: CashSale[];
  purchases: PurchaseRecord[];
  stockMovements: StockMovement[];
  customers: WholesaleCustomer[];
  suppliers: WholesaleSupplier[];
  supplierPayments: SupplierPaymentRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  expenses: WholesaleExpense[];
  categories: WholesaleCategory[];
  serialUsers: SerialUserAccount[];
  serialCounters: SerialCounterRecord[];
  centralOrders: CentralOrder[];
  billingCounters: BillingCounter[];
  settings: AppSettings;
  metrics: BusinessMetrics;

  // Accounting Module collections & computed summary
  accountingSettings: AccountingSettings;
  packageAllocations: PackageAllocationRecord[];
  matrixPlacements: MatrixPlacementNode[];
  accountingCommissions: AccountingCommissionRecord[];
  accountingSettlements: AccountingSettlementRecord[];
  accountingAuditLogs: AccountingAuditLogRecord[];
  accountingMetrics: AccountingDashboardMetrics;
  memberPayables: MemberPayableSummary[];
  matrixTrees: MatrixTreeConfig[];
  matrixPlacementHistory: MatrixPlacementHistoryRecord[];
  commissionRuleConfig: CommissionRuleConfig;
  commissionConfigHistory: CommissionConfigHistoryRecord[];

  // V8 Binary, Unified Rules, GPG, Tokens, Entitlements & Trade Inquiries
  businessRuleConfig: BusinessRuleConfig;
  businessRuleHistory: BusinessRuleHistoryRecord[];
  binaryNodes: BinaryTreeNode[];
  binaryMatchLogs: BinaryMatchLogRecord[];
  commissionAdjustments: CommissionAdjustmentRecord[];
  gpgMonthlyStates: GpgMonthlyStateRecord[];
  tokenWallets: TokenWalletRecord[];
  tokenVouchers: TokenVoucherRecord[];
  entitlementLedgers: EntitlementLedgerRecord[];
  tradeInquiries: TradeInquiryRecord[];

  // Actions
  refreshAllData: () => Promise<void>;
  ensureAdminDataLoaded: () => Promise<void>;
  saveProduct: (product: ClothingProduct) => Promise<{ success: boolean; error?: string }>;
  deleteProduct: (id: string) => Promise<{ success: boolean; error?: string }>;
  
  // Stock adjustments
  adjustVariantStock: (
    productId: string,
    variantId: string,
    delta: number,
    type: 'adjustment' | 'damaged' | 'purchase_return',
    reason: string
  ) => Promise<{ success: boolean; error?: string }>;

  // Purchases
  recordPurchase: (
    purchase: Omit<PurchaseRecord, 'id' | 'createdAt'>
  ) => Promise<{ success: boolean; purchase?: PurchaseRecord; error?: string }>;

  // Cash POS Sales
  processCashSale: (
    saleData: Omit<CashSale, 'id' | 'timestamp' | 'status'>
  ) => Promise<{ success: boolean; sale?: CashSale; error?: string }>;
  
  // Refund / Reversal
  reverseSale: (saleId: string, reason: string) => Promise<{ success: boolean; error?: string }>;

  // Confirmed Bill Payment Recording
  recordBillPayment: (
    saleId: string,
    paymentData: {
      amount: number;
      paymentMethod: string;
      reference: string;
      notes?: string;
      staffName?: string;
    }
  ) => Promise<{ success: boolean; error?: string; sale?: CashSale }>;

  // Customers, Suppliers, Expenses, Categories
  saveCustomer: (customer: WholesaleCustomer) => Promise<{ success: boolean; error?: string }>;
  deleteCustomer: (id: string) => Promise<{ success: boolean; error?: string }>;
  createCustomerWithSerial: (data: {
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
  }) => Promise<{ customer: WholesaleCustomer; serialNumber: string }>;
  setCustomerAccessStatus: (
    customerId: string,
    status: AccountStatus,
    approvalStatus?: 'approved' | 'pending' | 'rejected'
  ) => Promise<void>;
  approveCustomer: (customerId: string, category?: CustomerCategory) => Promise<{ success: boolean; error?: string }>;
  rejectCustomer: (customerId: string, reason?: string) => Promise<{ success: boolean; error?: string }>;
  suspendCustomer: (customerId: string) => Promise<{ success: boolean; error?: string }>;
  reactivateCustomer: (customerId: string) => Promise<{ success: boolean; error?: string }>;
  deactivateCustomer: (customerId: string, reason?: string) => Promise<{ success: boolean; error?: string }>;
  requestCustomerReactivation: (customerId: string, reason: string) => Promise<{ success: boolean; error?: string }>;
  approveCustomerReactivation: (customerId: string, actor?: string) => Promise<{ success: boolean; error?: string }>;
  archiveCustomer: (customerId: string) => Promise<{ success: boolean; error?: string }>;
  unarchiveCustomer: (customerId: string) => Promise<{ success: boolean; error?: string }>;
  detectBackupCollisions: (backupData: any) => Promise<{
    totalCollisions: number;
    storeCollisions: Record<string, { count: number; collidingIds: string[] }>;
  }>;
  consolidateDesignatedPosCounter: () => Promise<BillingCounter>;
  updateCbfAmounts: (amounts: { C?: number | null; B?: number | null; F?: number | null }) => Promise<AppSettings>;
  getCbfAmounts: () => Promise<{ C: number | null; B: number | null; F: number | null }>;

  saveSupplier: (supplier: WholesaleSupplier) => Promise<{ success: boolean; error?: string }>;
  deleteSupplier: (id: string) => Promise<{ success: boolean; error?: string }>;
  recordSupplierPayment: (
    payment: Omit<SupplierPaymentRecord, 'id' | 'createdAt'>
  ) => Promise<{ success: boolean; payment?: SupplierPaymentRecord; error?: string }>;
  recordCustomerAdvance: (
    advance: Omit<CustomerAdvanceRecord, 'id' | 'createdAt' | 'status' | 'allocatedAmount' | 'remainingAmount' | 'allocatedInvoices'>
  ) => Promise<{ success: boolean; advance?: CustomerAdvanceRecord; error?: string }>;
  allocateCustomerAdvance: (
    advanceId: string,
    invoiceNumber: string,
    amountToAllocate: number
  ) => Promise<{ success: boolean; error?: string }>;
  saveExpense: (expense: WholesaleExpense) => Promise<{ success: boolean; error?: string }>;
  deleteExpense: (id: string) => Promise<{ success: boolean; error?: string }>;
  saveCategory: (category: WholesaleCategory) => Promise<{ success: boolean; error?: string }>;
  deleteCategory: (id: string) => Promise<{ success: boolean; error?: string }>;

  // Central Orders & Workstations
  saveCentralOrder: (order: CentralOrder) => Promise<void>;
  atomicBillCentralOrder: (
    orderId: string,
    billingDetails: { staffName: string; counterId: string; gstPercent?: number }
  ) => Promise<{ success: boolean; invoiceNumber?: string; order?: CentralOrder; error?: string }>;
  atomicReverseCentralOrder: (
    orderId: string,
    reason: string,
    staffName: string,
    counterId?: string
  ) => Promise<{ success: boolean; error?: string }>;
  saveBillingCounter: (counter: BillingCounter) => Promise<void>;

  // Settings & Security
  updateSettings: (newSettings: Partial<AppSettings>) => Promise<void>;
  isAppLocked: boolean;
  lockApp: () => void;
  unlockWithPin: (pin: string) => Promise<boolean>;
  setOwnerPin: (pin: string) => Promise<void>;
  removeOwnerPin: () => Promise<void>;

  // Backup & Restore
  exportJsonBackup: () => Promise<void>;
  validateBackupData: (backupData: any) => BackupValidationResult;
  restoreJsonBackup: (
    jsonContent: string,
    options?: RestoreBackupOptions
  ) => Promise<{
    success: boolean;
    error?: string;
    isLegacyOrPartial?: boolean;
    missingStores?: string[];
    restoredStores?: string[];
    preservedStores?: string[];
  }>;
  exportProductsCsv: () => void;
  exportSalesCsv: () => void;
  exportInventoryCsv: () => void;

  // Accounting Module Actions
  saveAccountingSettings: (
    nextSettings: Omit<AccountingSettings, 'id' | 'updatedAt'>,
    actor?: string
  ) => Promise<{ success: boolean; settings?: AccountingSettings; error?: string }>;
  placeMemberInMatrix: (
    customerId: string,
    sponsorCustomerId?: string | null,
    actor?: string
  ) => Promise<{ success: boolean; placement?: MatrixPlacementNode; error?: string }>;
  recordPackageAllocation: (params: {
    customerId: string;
    sourceType: 'cash_sale' | 'central_order' | 'direct_c_package';
    saleId?: string;
    invoiceNumber?: string;
    orderId?: string;
    orderNumber?: string;
    sourceKey?: string;
    notes?: string;
    actor?: string;
  }) => Promise<{ success: boolean; allocation?: PackageAllocationRecord; error?: string }>;
  issueRapidMoney: (
    customerId: string,
    packageAllocationId: string,
    actor?: string
  ) => Promise<{ success: boolean; commission?: AccountingCommissionRecord; error?: string }>;
  distributeMatrixCommission: (
    packageAllocationId: string,
    actor?: string,
    options?: { treeId?: string; transactionDate?: string }
  ) => Promise<{ success: boolean; commissions?: AccountingCommissionRecord[]; error?: string }>;
  recordAccountingSettlement: (params: {
    targetType: AccountingSettlementTarget;
    customerId?: string;
    amount: number;
    paymentMethod: 'bank_transfer' | 'cash' | 'fonepay_qr' | 'cheque' | 'tax_challan';
    referenceNumber: string;
    notes?: string;
    idempotencyKey?: string;
    actor?: string;
  }) => Promise<{ success: boolean; settlement?: AccountingSettlementRecord; error?: string }>;

  // Matrix Management & Configurable Commission Engine Actions
  saveMatrixTreeConfig: (
    config: Omit<MatrixTreeConfig, 'createdAt' | 'updatedAt'> & { createdAt?: string },
    actor?: string
  ) => Promise<{ success: boolean; tree?: MatrixTreeConfig; error?: string }>;
  placeMemberInMatrixAdvanced: (params: {
    treeId?: string;
    customerId: string;
    sponsorCustomerId?: string | null;
    parentCustomerId?: string | null;
    positionIndex?: number | null;
    placementMode?: 'manual' | 'automatic_bfs';
    isTreeHead?: boolean;
    actor?: string;
    reason?: string;
  }) => Promise<{ success: boolean; placement?: MatrixPlacementNode; error?: string }>;
  moveMemberPlacement: (params: {
    treeId?: string;
    customerId: string;
    newParentCustomerId: string | null;
    newPositionIndex: number;
    newSponsorCustomerId?: string | null;
    reason: string;
    actor: string;
    authorizationConfirmed: boolean;
  }) => Promise<{ success: boolean; placement?: MatrixPlacementNode; error?: string }>;
  createMemberAndPlaceInTree: (params: {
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
  }) => Promise<{
    success: boolean;
    customer?: WholesaleCustomer;
    serialNumber?: string;
    placement?: MatrixPlacementNode;
    error?: string;
  }>;
  saveCommissionRuleConfig: (params: {
    config: Omit<CommissionRuleConfig, 'id' | 'version' | 'updatedAt' | 'updatedBy'>;
    effectiveDate: string;
    reason: string;
    actor?: string;
    acknowledgePoolOverflow?: boolean;
  }) => Promise<{
    success: boolean;
    config?: CommissionRuleConfig;
    preview?: CommissionConfigPreviewResult;
    error?: string;
  }>;
  reassignTreeHead: (params: {
    treeId?: string;
    newHeadCustomerId: string;
    reason: string;
    actor?: string;
    authorizationConfirmed: boolean;
  }) => Promise<{ success: boolean; headNode?: MatrixPlacementNode; error?: string }>;

  // V8 Actions: Unified Rules, F/B/C Packages, C Rank, Binary L/R, Wallet Release/Adjust, GPG, Tokens, Entitlements, Lifecycle Orders & Inquiries
  saveBusinessRuleConfig: (params: {
    config: BusinessRuleConfig;
    actor?: string;
    changeNotes?: string;
  }) => Promise<{ success: boolean; config?: BusinessRuleConfig; error?: string }>;
  recordPackageAllocationForPackage: (params: {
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
  }) => Promise<{ success: boolean; allocation?: PackageAllocationRecord; error?: string }>;
  recalculateCustomerCRank: (customerId: string) => Promise<{ achieved: boolean; optionMatched: string; explanation: string }>;
  placeMemberInBinaryTree: (params: {
    customerId: string;
    parentNodeId: string | null;
    side: 'ROOT' | 'L' | 'R';
    sponsorCustomerId?: string | null;
    actor?: string;
  }) => Promise<{ success: boolean; node?: BinaryTreeNode; error?: string }>;
  runBinaryMatchingForPackage: (
    packageAllocationId: string,
    actor?: string
  ) => Promise<{ success: boolean; matchLogs?: BinaryMatchLogRecord[]; error?: string }>;
  approveCommissionRecords: (
    commissionIds: string[],
    actor?: string
  ) => Promise<{ success: boolean; count: number; error?: string }>;
  releaseMonthlyCommissions: (params: {
    customerId?: string;
    actor?: string;
    issueTokens?: boolean;
  }) => Promise<{ success: boolean; releasedCount: number; releasedNetTotal: number; tokensIssued: number; error?: string }>;
  recordCommissionAdjustment: (params: {
    customerId: string;
    adjustmentType: 'credit' | 'debit';
    amount: number;
    reason: string;
    walletStageTarget?: 'pending' | 'approved' | 'released';
    actor?: string;
  }) => Promise<{ success: boolean; adjustment?: CommissionAdjustmentRecord; error?: string }>;
  getOrInitGpgState: (customerId: string, monthKey?: string) => Promise<GpgMonthlyStateRecord | null>;
  requestGpgNextMonthSwitch: (
    customerId: string,
    nextMode: 'personal' | 'team',
    currentMonthKey?: string
  ) => Promise<{ success: boolean; state?: GpgMonthlyStateRecord; error?: string }>;
  creditGpgQualificationVolume: (params: {
    customerId: string;
    volumeInr: number;
    monthKey?: string;
    actor?: string;
  }) => Promise<{ success: boolean; state?: GpgMonthlyStateRecord; error?: string }>;
  issueTokensToCustomer: (params: {
    customerId: string;
    tokens: number;
    reason?: string;
    actor?: string;
  }) => Promise<{ success: boolean; wallet?: TokenWalletRecord; error?: string }>;
  createTokenCashCounterVoucher: (params: {
    customerId: string;
    tokensRequested: number;
  }) => Promise<{ success: boolean; voucher?: TokenVoucherRecord; error?: string }>;
  redeemTokenVoucherAtCashCounter: (params: {
    voucherCodeOrId: string;
    staffName: string;
    counterReference?: string;
  }) => Promise<{ success: boolean; voucher?: TokenVoucherRecord; error?: string }>;
  ensureCustomerEntitlement: (customerId: string, packageType?: CustomerCategory) => Promise<EntitlementLedgerRecord | null>;
  submitPendingCentralOrder: (
    orderDraft: Omit<CentralOrder, 'orderNumber' | 'status'> & { orderNumber?: string }
  ) => Promise<{ success: boolean; order?: CentralOrder; error?: string }>;
  customerCancelPendingOrder: (
    orderId: string,
    customerId: string,
    reason?: string
  ) => Promise<{ success: boolean; order?: CentralOrder; error?: string }>;
  adminApproveCentralOrder: (params: {
    orderId: string;
    items?: CentralOrderItem[];
    actor?: string;
    assignOfficialOrderNumber?: boolean;
  }) => Promise<{ success: boolean; order?: CentralOrder; error?: string }>;
  adminDispatchCentralOrder: (params: {
    orderId: string;
    roleLock: 'main_admin';
    staffName: string;
    counterId?: string;
    transporterName?: string;
    trackingNumber?: string;
  }) => Promise<{ success: boolean; order?: CentralOrder; error?: string }>;
  markOrderDigitalBillSeen: (orderId: string) => Promise<void>;
  saveTradeInquiry: (params: {
    businessName: string;
    contactName: string;
    phone: string;
    email?: string;
    city: string;
    message: string;
  }) => Promise<{ success: boolean; inquiry?: TradeInquiryRecord; error?: string }>;
}

const ClothingWholesaleContext = createContext<ClothingWholesaleContextType | null>(null);

// Helper for SHA-256 PIN hashing using native Web Crypto API (offline-safe, no external dependency)
async function hashPin(pin: string): Promise<string> {
  const msgUint8 = new TextEncoder().encode(pin);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const ClothingWholesaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();
  const [isDbReady, setIsDbReady] = useState(false);
  const [isAdminDataLoaded, setIsAdminDataLoaded] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const adminLoadPromiseRef = useRef<Promise<void> | null>(null);
  const pendingSelfMutationsRef = useRef<number>(0);

  const runScopedMutation = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    pendingSelfMutationsRef.current += 1;
    try {
      return await fn();
    } finally {
      window.setTimeout(() => {
        pendingSelfMutationsRef.current = Math.max(0, pendingSelfMutationsRef.current - 1);
      }, 60);
    }
  }, []);

  const [products, setProducts] = useState<ClothingProduct[]>([]);
  const [sales, setSales] = useState<CashSale[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [suppliers, setSuppliers] = useState<WholesaleSupplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentRecord[]>([]);
  const [customerAdvances, setCustomerAdvances] = useState<CustomerAdvanceRecord[]>([]);
  const [expenses, setExpenses] = useState<WholesaleExpense[]>([]);
  const [categories, setCategories] = useState<WholesaleCategory[]>([]);
  const [serialUsers, setSerialUsers] = useState<SerialUserAccount[]>([]);
  const [serialCounters, setSerialCounters] = useState<SerialCounterRecord[]>([]);
  const [centralOrders, setCentralOrders] = useState<CentralOrder[]>([]);
  const [billingCounters, setBillingCounters] = useState<BillingCounter[]>([]);
  const [accountingSettings, setAccountingSettings] = useState<AccountingSettings>(() =>
    clothingDb.getDefaultAccountingSettings()
  );
  const [packageAllocations, setPackageAllocations] = useState<PackageAllocationRecord[]>([]);
  const [matrixPlacements, setMatrixPlacements] = useState<MatrixPlacementNode[]>([]);
  const [accountingCommissions, setAccountingCommissions] = useState<AccountingCommissionRecord[]>([]);
  const [accountingSettlements, setAccountingSettlements] = useState<AccountingSettlementRecord[]>([]);
  const [accountingAuditLogs, setAccountingAuditLogs] = useState<AccountingAuditLogRecord[]>([]);
  const [matrixTrees, setMatrixTrees] = useState<MatrixTreeConfig[]>(() => [
    clothingDb.getDefaultMatrixTreeConfig('main'),
  ]);
  const [matrixPlacementHistory, setMatrixPlacementHistory] = useState<MatrixPlacementHistoryRecord[]>([]);
  const [commissionRuleConfig, setCommissionRuleConfig] = useState<CommissionRuleConfig>(() =>
    clothingDb.getDefaultCommissionRuleConfig()
  );
  const [commissionConfigHistory, setCommissionConfigHistory] = useState<CommissionConfigHistoryRecord[]>([]);
  const [businessRuleConfig, setBusinessRuleConfig] = useState<BusinessRuleConfig>(() =>
    createDefaultBusinessRuleConfig()
  );
  const [businessRuleHistory, setBusinessRuleHistory] = useState<BusinessRuleHistoryRecord[]>([]);
  const [binaryNodes, setBinaryNodes] = useState<BinaryTreeNode[]>([]);
  const [binaryMatchLogs, setBinaryMatchLogs] = useState<BinaryMatchLogRecord[]>([]);
  const [commissionAdjustments, setCommissionAdjustments] = useState<CommissionAdjustmentRecord[]>([]);
  const [gpgMonthlyStates, setGpgMonthlyStates] = useState<GpgMonthlyStateRecord[]>([]);
  const [tokenWallets, setTokenWallets] = useState<TokenWalletRecord[]>([]);
  const [tokenVouchers, setTokenVouchers] = useState<TokenVoucherRecord[]>([]);
  const [entitlementLedgers, setEntitlementLedgers] = useState<EntitlementLedgerRecord[]>([]);
  const [tradeInquiries, setTradeInquiries] = useState<TradeInquiryRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() =>
    isCleanTestModeEnabled()
      ? getCleanTestAppSettings()
      : {
          id: 'main',
          businessName: 'My Wholesale Business',
          tradingName: 'Vanguard Wholesale',
          panVatNumber: '601234567',
          address: 'New Road Garment Hub, Kathmandu, Nepal',
          phone: '+977-1-4220000',
          email: 'sales@example.com',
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

  // Never lock storefront on startup; Owner PIN lock applies strictly inside Admin Portal when requested
  const [isAppLocked, setIsAppLocked] = useState<boolean>(false);

  // Phase 2: Load remaining admin/reporting stores on demand or right after storefront idle
  const ensureAdminDataLoaded = useCallback(async () => {
    if (adminLoadPromiseRef.current) {
      return adminLoadPromiseRef.current;
    }
    const loader = (async () => {
      try {
        await clothingDb.seedAdditionalModulesIfEmpty();
        const [
          sls,
          purs,
          movs,
          custs,
          supps,
          sPays,
          cAdvs,
          exps,
          sUsers,
          cOrders,
          bCounters,
          accSettings,
          pkgAllocs,
          mxPlacements,
          accComms,
          accSetts,
          accAudits,
          mxTrees,
          mxHist,
          commCfg,
          commHist,
          sCounters,
          bRules,
          bRuleHist,
          bNodes,
          bLogs,
          cAdjs,
          gpgStates,
          tWallets,
          tVouchers,
          entLedgers,
          inquiries,
        ] = await Promise.all([
          clothingDb.getAllSales(),
          clothingDb.getAllPurchases(),
          clothingDb.getAllStockMovements(),
          clothingDb.getAllCustomers(),
          clothingDb.getAllSuppliers(),
          clothingDb.getAllSupplierPayments(),
          clothingDb.getAllCustomerAdvances(),
          clothingDb.getAllExpenses(),
          clothingDb.getAllSerialUsers(),
          clothingDb.getAllCentralOrders(),
          clothingDb.getAllBillingCounters(),
          clothingDb.getAccountingSettings(),
          clothingDb.getAllPackageAllocations(),
          clothingDb.getAllMatrixPlacements(),
          clothingDb.getAllAccountingCommissions(),
          clothingDb.getAllAccountingSettlements(),
          clothingDb.getAllAccountingAuditLogs(),
          clothingDb.getAllMatrixTrees(),
          clothingDb.getAllMatrixPlacementHistory(),
          clothingDb.getCommissionRuleConfig(),
          clothingDb.getCommissionConfigHistory(),
          clothingDb.getAllSerialCounters(),
          clothingDb.getBusinessRuleConfig(),
          clothingDb.getBusinessRuleHistory(),
          clothingDb.getAllBinaryNodes(),
          clothingDb.getAllBinaryMatchLogs(),
          clothingDb.getAllCommissionAdjustments(),
          clothingDb.getAllGpgMonthlyStates(),
          clothingDb.getAllTokenWallets(),
          clothingDb.getAllTokenVouchers(),
          clothingDb.getAllEntitlementLedgers(),
          clothingDb.getAllTradeInquiries(),
        ]);

        setSales(sls);
        setPurchases(purs);
        setStockMovements(movs);
        setCustomers(custs);
        setSuppliers(supps);
        setSupplierPayments(sPays);
        setCustomerAdvances(cAdvs);
        setExpenses(exps);
        setSerialUsers(sUsers);
        setSerialCounters(sCounters);
        setCentralOrders(cOrders);
        setBillingCounters(bCounters);
        setAccountingSettings(accSettings);
        setPackageAllocations(pkgAllocs);
        setMatrixPlacements(mxPlacements);
        setAccountingCommissions(accComms);
        setAccountingSettlements(accSetts);
        setAccountingAuditLogs(accAudits);
        setMatrixTrees(mxTrees);
        setMatrixPlacementHistory(mxHist);
        setCommissionRuleConfig(commCfg);
        setCommissionConfigHistory(commHist);
        setBusinessRuleConfig(bRules);
        setBusinessRuleHistory(bRuleHist);
        setBinaryNodes(bNodes);
        setBinaryMatchLogs(bLogs);
        setCommissionAdjustments(cAdjs);
        setGpgMonthlyStates(gpgStates);
        setTokenWallets(tWallets);
        setTokenVouchers(tVouchers);
        setEntitlementLedgers(entLedgers);
        setTradeInquiries(inquiries);
        setIsAdminDataLoaded(true);
      } catch (err) {
        console.error('Deferred admin data load failed:', err);
      } finally {
        adminLoadPromiseRef.current = null;
      }
    })();
    adminLoadPromiseRef.current = loader;
    return loader;
  }, []);

  // Phase 1 Fast Boot: Load only storefront-critical collections so Store Portal opens rapidly on mobile
  const initDatabase = useCallback(async () => {
    try {
      await clothingDb.seedInitialDataIfEmpty(INITIAL_CLOTHING_PRODUCTS);

      const [prods, stgs, cats] = await Promise.all([
        clothingDb.getAllProducts(),
        clothingDb.getSettings(),
        clothingDb.getAllCategories(),
      ]);

      setProducts(prods);
      setSettings(stgs);
      setCategories(cats);
      setIsDbReady(true);
    } catch (err: any) {
      console.error('IndexedDB initialization failed:', err);
      setDbError(err?.message || 'Failed to initialize local IndexedDB storage');
      setIsDbReady(true);
    }
  }, []);

  const refreshAllData = useCallback(async () => {
    try {
      const [
        prods,
        sls,
        purs,
        movs,
        stgs,
        custs,
        supps,
        sPays,
        cAdvs,
        exps,
        cats,
        sUsers,
        cOrders,
        bCounters,
        accSettings,
        pkgAllocs,
        mxPlacements,
        accComms,
        accSetts,
        accAudits,
        mxTrees,
        mxHist,
        commCfg,
        commHist,
        sCounters,
        bRules,
        bRuleHist,
        bNodes,
        bLogs,
        cAdjs,
        gpgStates,
        tWallets,
        tVouchers,
        entLedgers,
        inquiries,
      ] = await Promise.all([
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
        clothingDb.getAccountingSettings(),
        clothingDb.getAllPackageAllocations(),
        clothingDb.getAllMatrixPlacements(),
        clothingDb.getAllAccountingCommissions(),
        clothingDb.getAllAccountingSettlements(),
        clothingDb.getAllAccountingAuditLogs(),
        clothingDb.getAllMatrixTrees(),
        clothingDb.getAllMatrixPlacementHistory(),
        clothingDb.getCommissionRuleConfig(),
        clothingDb.getCommissionConfigHistory(),
        clothingDb.getAllSerialCounters(),
        clothingDb.getBusinessRuleConfig(),
        clothingDb.getBusinessRuleHistory(),
        clothingDb.getAllBinaryNodes(),
        clothingDb.getAllBinaryMatchLogs(),
        clothingDb.getAllCommissionAdjustments(),
        clothingDb.getAllGpgMonthlyStates(),
        clothingDb.getAllTokenWallets(),
        clothingDb.getAllTokenVouchers(),
        clothingDb.getAllEntitlementLedgers(),
        clothingDb.getAllTradeInquiries(),
      ]);
      setProducts(prods);
      setSales(sls);
      setPurchases(purs);
      setStockMovements(movs);
      setSettings(stgs);
      setCustomers(custs);
      setSuppliers(supps);
      setSupplierPayments(sPays);
      setCustomerAdvances(cAdvs);
      setExpenses(exps);
      setCategories(cats);
      setSerialUsers(sUsers);
      setSerialCounters(sCounters);
      setCentralOrders(cOrders);
      setBillingCounters(bCounters);
      setAccountingSettings(accSettings);
      setPackageAllocations(pkgAllocs);
      setMatrixPlacements(mxPlacements);
      setAccountingCommissions(accComms);
      setAccountingSettlements(accSetts);
      setAccountingAuditLogs(accAudits);
      setMatrixTrees(mxTrees);
      setMatrixPlacementHistory(mxHist);
      setCommissionRuleConfig(commCfg);
      setCommissionConfigHistory(commHist);
      setBusinessRuleConfig(bRules);
      setBusinessRuleHistory(bRuleHist);
      setBinaryNodes(bNodes);
      setBinaryMatchLogs(bLogs);
      setCommissionAdjustments(cAdjs);
      setGpgMonthlyStates(gpgStates);
      setTokenWallets(tWallets);
      setTokenVouchers(tVouchers);
      setEntitlementLedgers(entLedgers);
      setTradeInquiries(inquiries);
      setIsAdminDataLoaded(true);
    } catch (err) {
      console.error('Failed to refresh data from IndexedDB:', err);
    }
  }, []);

  const refreshScopedEntity = useCallback(
    async (entity?: string) => {
      try {
        switch (entity) {
          case 'products': {
            setProducts(await clothingDb.getAllProducts());
            break;
          }
          case 'inventory': {
            const [prods, movs] = await Promise.all([
              clothingDb.getAllProducts(),
              clothingDb.getAllStockMovements(),
            ]);
            setProducts(prods);
            setStockMovements(movs);
            break;
          }
          case 'settings': {
            setSettings(await clothingDb.getSettings());
            break;
          }
          case 'customers':
          case 'serialUsers': {
            const [custs, sUsers, sCounters] = await Promise.all([
              clothingDb.getAllCustomers(),
              clothingDb.getAllSerialUsers(),
              clothingDb.getAllSerialCounters(),
            ]);
            setCustomers(custs);
            setSerialUsers(sUsers);
            setSerialCounters(sCounters);
            break;
          }
          case 'centralOrders': {
            setCentralOrders(await clothingDb.getAllCentralOrders());
            break;
          }
          case 'purchases': {
            const [prods, purs, movs, supps] = await Promise.all([
              clothingDb.getAllProducts(),
              clothingDb.getAllPurchases(),
              clothingDb.getAllStockMovements(),
              clothingDb.getAllSuppliers(),
            ]);
            setProducts(prods);
            setPurchases(purs);
            setStockMovements(movs);
            setSuppliers(supps);
            break;
          }
          case 'sales': {
            const [prods, sls, movs, cOrders, custs] = await Promise.all([
              clothingDb.getAllProducts(),
              clothingDb.getAllSales(),
              clothingDb.getAllStockMovements(),
              clothingDb.getAllCentralOrders(),
              clothingDb.getAllCustomers(),
            ]);
            setProducts(prods);
            setSales(sls);
            setStockMovements(movs);
            setCentralOrders(cOrders);
            setCustomers(custs);
            break;
          }
          case 'supplierPayments':
          case 'suppliers': {
            const [supps, sPays] = await Promise.all([
              clothingDb.getAllSuppliers(),
              clothingDb.getAllSupplierPayments(),
            ]);
            setSuppliers(supps);
            setSupplierPayments(sPays);
            break;
          }
          case 'customerAdvances': {
            const [cAdvs, custs, sls] = await Promise.all([
              clothingDb.getAllCustomerAdvances(),
              clothingDb.getAllCustomers(),
              clothingDb.getAllSales(),
            ]);
            setCustomerAdvances(cAdvs);
            setCustomers(custs);
            setSales(sls);
            break;
          }
          case 'businessRules': {
            const [bRules, bHist] = await Promise.all([
              clothingDb.getBusinessRuleConfig(),
              clothingDb.getBusinessRuleHistory(),
            ]);
            setBusinessRuleConfig(bRules);
            setBusinessRuleHistory(bHist);
            break;
          }
          case 'binaryNodes': {
            const [bNodes, bLogs] = await Promise.all([
              clothingDb.getAllBinaryNodes(),
              clothingDb.getAllBinaryMatchLogs(),
            ]);
            setBinaryNodes(bNodes);
            setBinaryMatchLogs(bLogs);
            break;
          }
          case 'gpgMonthlyStates': {
            setGpgMonthlyStates(await clothingDb.getAllGpgMonthlyStates());
            break;
          }
          case 'tokenWallets':
          case 'tokenVouchers': {
            const [tWallets, tVouchers] = await Promise.all([
              clothingDb.getAllTokenWallets(),
              clothingDb.getAllTokenVouchers(),
            ]);
            setTokenWallets(tWallets);
            setTokenVouchers(tVouchers);
            break;
          }
          case 'entitlementLedgers': {
            setEntitlementLedgers(await clothingDb.getAllEntitlementLedgers());
            break;
          }
          case 'tradeInquiries': {
            setTradeInquiries(await clothingDb.getAllTradeInquiries());
            break;
          }
          case 'packageAllocations':
          case 'accountingCommissions':
          case 'accounting': {
            const [
              accSettings,
              pkgAllocs,
              mxPlacements,
              accComms,
              accSetts,
              accAudits,
              exps,
              custs,
              sUsers,
              mxTrees,
              mxHist,
              commCfg,
              commHist,
              sCounters,
              bRules,
              bHist,
              bNodes,
              bLogs,
              cAdjs,
              gpgStates,
              tWallets,
              tVouchers,
              entLedgers,
            ] = await Promise.all([
              clothingDb.getAccountingSettings(),
              clothingDb.getAllPackageAllocations(),
              clothingDb.getAllMatrixPlacements(),
              clothingDb.getAllAccountingCommissions(),
              clothingDb.getAllAccountingSettlements(),
              clothingDb.getAllAccountingAuditLogs(),
              clothingDb.getAllExpenses(),
              clothingDb.getAllCustomers(),
              clothingDb.getAllSerialUsers(),
              clothingDb.getAllMatrixTrees(),
              clothingDb.getAllMatrixPlacementHistory(),
              clothingDb.getCommissionRuleConfig(),
              clothingDb.getCommissionConfigHistory(),
              clothingDb.getAllSerialCounters(),
              clothingDb.getBusinessRuleConfig(),
              clothingDb.getBusinessRuleHistory(),
              clothingDb.getAllBinaryNodes(),
              clothingDb.getAllBinaryMatchLogs(),
              clothingDb.getAllCommissionAdjustments(),
              clothingDb.getAllGpgMonthlyStates(),
              clothingDb.getAllTokenWallets(),
              clothingDb.getAllTokenVouchers(),
              clothingDb.getAllEntitlementLedgers(),
            ]);
            setAccountingSettings(accSettings);
            setPackageAllocations(pkgAllocs);
            setMatrixPlacements(mxPlacements);
            setAccountingCommissions(accComms);
            setAccountingSettlements(accSetts);
            setAccountingAuditLogs(accAudits);
            setExpenses(exps);
            setCustomers(custs);
            setSerialUsers(sUsers);
            setSerialCounters(sCounters);
            setMatrixTrees(mxTrees);
            setMatrixPlacementHistory(mxHist);
            setCommissionRuleConfig(commCfg);
            setCommissionConfigHistory(commHist);
            setBusinessRuleConfig(bRules);
            setBusinessRuleHistory(bHist);
            setBinaryNodes(bNodes);
            setBinaryMatchLogs(bLogs);
            setCommissionAdjustments(cAdjs);
            setGpgMonthlyStates(gpgStates);
            setTokenWallets(tWallets);
            setTokenVouchers(tVouchers);
            setEntitlementLedgers(entLedgers);
            break;
          }
          default: {
            await refreshAllData();
          }
        }
      } catch (err) {
        console.error('Failed scoped IndexedDB refresh:', err);
      }
    },
    [refreshAllData]
  );

  useEffect(() => {
    initDatabase();

    const handleDbUpdated = (ev: Event) => {
      if (pendingSelfMutationsRef.current > 0) return;
      const entity = (ev as CustomEvent)?.detail?.entity;
      refreshScopedEntity(entity);
    };
    window.addEventListener('clothing_db_updated', handleDbUpdated);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('clothing_db_channel');
        bc.onmessage = (msg) => {
          refreshScopedEntity(msg?.data?.entity);
        };
      }
    } catch {
      // BroadcastChannel unavailable
    }

    return () => {
      window.removeEventListener('clothing_db_updated', handleDbUpdated);
      bc?.close();
    };
  }, [initDatabase, refreshScopedEntity]);

  // Products
  const saveProduct = async (product: ClothingProduct) => {
    try {
      await runScopedMutation(() => clothingDb.saveProduct(product));
      await refreshScopedEntity('products');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save product' };
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      await runScopedMutation(() => clothingDb.deleteProduct(id));
      await refreshScopedEntity('products');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to delete product' };
    }
  };

  // Stock adjustments
  const adjustVariantStock = async (
    productId: string,
    variantId: string,
    delta: number,
    type: 'adjustment' | 'damaged' | 'purchase_return',
    reason: string
  ) => {
    const res = await runScopedMutation(() =>
      clothingDb.recordStockAdjustment(productId, variantId, delta, type, reason)
    );
    if (res.success) {
      await refreshScopedEntity('inventory');
    }
    return res;
  };

  // Purchases
  const recordPurchase = async (purchase: Omit<PurchaseRecord, 'id' | 'createdAt'>) => {
    const res = await runScopedMutation(() => clothingDb.recordPurchase(purchase));
    if (res.success) {
      await refreshScopedEntity('purchases');
    }
    return res;
  };

  // Cash POS Sales
  const processCashSale = async (saleData: Omit<CashSale, 'id' | 'timestamp' | 'status'>) => {
    const res = await runScopedMutation(() =>
      clothingDb.processCashSale(saleData, settings.allowNegativeStock)
    );
    if (res.success) {
      await refreshScopedEntity('sales');
    }
    return res;
  };

  // Refund / Reversal
  const reverseSale = async (saleId: string, reason: string) => {
    const res = await runScopedMutation(() => clothingDb.reverseSale(saleId, reason));
    if (res.success) {
      await refreshScopedEntity('sales');
    }
    return res;
  };

  // Confirmed Bill Payment Recording
  const recordBillPayment = async (
    saleId: string,
    paymentData: {
      amount: number;
      paymentMethod: string;
      reference: string;
      notes?: string;
      staffName?: string;
    }
  ) => {
    const res = await runScopedMutation(() => clothingDb.recordBillPayment(saleId, paymentData));
    if (res.success) {
      await refreshScopedEntity('sales');
    }
    return res;
  };

  // Settings
  const updateSettings = async (newSettings: Partial<AppSettings>) => {
    const updated: AppSettings = { ...settings, ...newSettings };
    await clothingDb.saveSettings(updated);
    setSettings(updated);
  };

  // PIN security
  const unlockWithPin = async (pin: string): Promise<boolean> => {
    if (!settings.ownerPinHash) {
      setIsAppLocked(false);
      return true;
    }
    const isValid = await clothingDb.verifyOwnerPin(pin);
    if (isValid) {
      setIsAppLocked(false);
      return true;
    }
    return false;
  };

  const setOwnerPin = async (pin: string) => {
    await clothingDb.setOwnerPin(pin);
    const updated = await clothingDb.getSettings();
    setSettings(updated);
  };

  const removeOwnerPin = async () => {
    await clothingDb.removeOwnerPin();
    const updated = await clothingDb.getSettings();
    setSettings(updated);
    setIsAppLocked(false);
  };

  // Export full JSON Backup
  const exportJsonBackup = async () => {
    const backup = await clothingDb.exportFullBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clothing_wholesale_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    // Update last backup date in settings
    const nowIso = new Date().toISOString();
    await updateSettings({ lastBackupDate: nowIso });
  };

  // Restore from JSON Backup
  const restoreJsonBackup = async (
    jsonContent: string,
    options?: RestoreBackupOptions
  ) => {
    try {
      const parsed = JSON.parse(jsonContent);
      const res = await clothingDb.restoreFullBackup(parsed, options);
      if (res.success) {
        await refreshAllData();
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err?.message || 'Invalid JSON content.' };
    }
  };

  // CSV Exports
  const exportProductsCsv = () => {
    const headers = [
      'Product ID',
      'Name',
      'SKU',
      'Barcode',
      'Category',
      'Brand',
      'Supplier',
      'Unit',
      'Purchase Cost (NPR)',
      'Selling Price (NPR)',
      'Total Stock',
      'Variants Count',
    ];

    const rows = products.map((p) => [
      `"${p.id}"`,
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.sku}"`,
      `"${p.barcode || ''}"`,
      `"${p.category}"`,
      `"${p.brand}"`,
      `"${p.supplier}"`,
      `"${p.unit}"`,
      p.purchaseCost,
      p.sellingPrice,
      p.totalStock,
      p.variants.length,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `products_catalogue_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportInventoryCsv = () => {
    const headers = [
      'Product Name',
      'Product SKU',
      'Category',
      'Variant SKU',
      'Size',
      'Color',
      'Stock (Pcs/Units)',
      'Low Stock Threshold',
      'Unit Selling Price (NPR)',
      'Stock Valuation (NPR)',
    ];

    const rows: string[] = [];

    products.forEach((p) => {
      p.variants.forEach((v) => {
        rows.push([
          `"${p.name.replace(/"/g, '""')}"`,
          `"${p.sku}"`,
          `"${p.category}"`,
          `"${v.sku}"`,
          `"${v.size}"`,
          `"${v.color}"`,
          v.stock,
          v.lowStockAlert ?? settings.defaultLowStockThreshold,
          p.sellingPrice,
          v.stock * p.sellingPrice,
        ].join(','));
      });
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventory_by_size_color_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSalesCsv = () => {
    const headers = [
      'Invoice No',
      'Timestamp',
      'Customer',
      'Total Items',
      'Subtotal (NPR)',
      'Discount (NPR)',
      'VAT (NPR)',
      'Grand Total (NPR)',
      'Cash Received',
      'Change Returned',
      'Status',
    ];

    const rows = sales.map((s) => [
      `"${s.invoiceNumber}"`,
      `"${s.timestamp}"`,
      `"${(s.customerName || 'Walk-in Buyer').replace(/"/g, '""')}"`,
      s.items.reduce((sum, item) => sum + item.quantity, 0),
      s.subtotal,
      s.discountTotal,
      s.taxAmount,
      s.grandTotal,
      s.cashReceived,
      s.changeReturned,
      `"${s.status}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cash_sales_ledger_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Customers (v2)
  const saveCustomer = async (cust: WholesaleCustomer) => {
    try {
      await clothingDb.saveCustomer(cust);
      const updated = await clothingDb.getAllCustomers();
      setCustomers(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save customer' };
    }
  };

  const deleteCustomer = async (id: string) => {
    try {
      await clothingDb.deleteCustomer(id);
      const updated = await clothingDb.getAllCustomers();
      setCustomers(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to delete customer' };
    }
  };

  const createCustomerWithSerial = async (data: {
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
  }) => {
    const result = await clothingDb.createCustomerWithSerial(data);
    const [updatedCusts, updatedUsers, updatedCounters] = await Promise.all([
      clothingDb.getAllCustomers(),
      clothingDb.getAllSerialUsers(),
      clothingDb.getAllSerialCounters(),
    ]);
    setCustomers(updatedCusts);
    setSerialUsers(updatedUsers);
    setSerialCounters(updatedCounters);
    return result;
  };

  const setCustomerAccessStatus = async (
    customerId: string,
    status: AccountStatus,
    approvalStatus?: 'approved' | 'pending' | 'rejected'
  ) => {
    await clothingDb.setCustomerAccessStatus(customerId, status, approvalStatus);
    const [updatedCusts, updatedUsers] = await Promise.all([
      clothingDb.getAllCustomers(),
      clothingDb.getAllSerialUsers(),
    ]);
    setCustomers(updatedCusts);
    setSerialUsers(updatedUsers);
  };

  const approveCustomer = async (customerId: string, category?: CustomerCategory) => {
    const res = await clothingDb.approveCustomer(customerId, category);
    if (res.success) {
      const [updatedCusts, updatedUsers] = await Promise.all([
        clothingDb.getAllCustomers(),
        clothingDb.getAllSerialUsers(),
      ]);
      setCustomers(updatedCusts);
      setSerialUsers(updatedUsers);
    }
    return res;
  };

  const rejectCustomer = async (customerId: string, reason?: string) => {
    const res = await clothingDb.rejectCustomer(customerId, reason);
    if (res.success) {
      const [updatedCusts, updatedUsers] = await Promise.all([
        clothingDb.getAllCustomers(),
        clothingDb.getAllSerialUsers(),
      ]);
      setCustomers(updatedCusts);
      setSerialUsers(updatedUsers);
    }
    return res;
  };

  const suspendCustomer = async (customerId: string) => {
    const res = await clothingDb.suspendCustomer(customerId);
    if (res.success) {
      const [updatedCusts, updatedUsers] = await Promise.all([
        clothingDb.getAllCustomers(),
        clothingDb.getAllSerialUsers(),
      ]);
      setCustomers(updatedCusts);
      setSerialUsers(updatedUsers);
    }
    return res;
  };

  const reactivateCustomer = async (customerId: string) => {
    const res = await clothingDb.reactivateCustomer(customerId);
    if (res.success) {
      const [updatedCusts, updatedUsers] = await Promise.all([
        clothingDb.getAllCustomers(),
        clothingDb.getAllSerialUsers(),
      ]);
      setCustomers(updatedCusts);
      setSerialUsers(updatedUsers);
    }
    return res;
  };

  const deactivateCustomerAction = async (customerId: string, reason?: string) => {
    const res = await runScopedMutation(() => clothingDb.deactivateCustomer(customerId, reason));
    if (res.success) {
      await refreshScopedEntity('customers');
    }
    return res;
  };

  const requestCustomerReactivationAction = async (customerId: string, reason: string) => {
    const res = await runScopedMutation(() => clothingDb.requestCustomerReactivation(customerId, reason));
    if (res.success) {
      await refreshScopedEntity('customers');
    }
    return res;
  };

  const approveCustomerReactivationAction = async (customerId: string, actor = 'Admin') => {
    const res = await runScopedMutation(() => clothingDb.approveCustomerReactivation(customerId, actor));
    if (res.success) {
      await refreshScopedEntity('customers');
    }
    return res;
  };

  const archiveCustomer = async (customerId: string) => {
    const res = await clothingDb.archiveCustomer(customerId);
    if (res.success) {
      const [updatedCusts, updatedUsers] = await Promise.all([
        clothingDb.getAllCustomers(),
        clothingDb.getAllSerialUsers(),
      ]);
      setCustomers(updatedCusts);
      setSerialUsers(updatedUsers);
    }
    return res;
  };

  const unarchiveCustomer = async (customerId: string) => {
    const res = await clothingDb.unarchiveCustomer(customerId);
    if (res.success) {
      const [updatedCusts, updatedUsers] = await Promise.all([
        clothingDb.getAllCustomers(),
        clothingDb.getAllSerialUsers(),
      ]);
      setCustomers(updatedCusts);
      setSerialUsers(updatedUsers);
    }
    return res;
  };

  const detectBackupCollisions = async (backupData: any) => {
    return clothingDb.detectBackupCollisions(backupData);
  };

  const consolidateDesignatedPosCounter = async () => {
    const mainCounter = await clothingDb.consolidateDesignatedPosCounter();
    const updated = await clothingDb.getAllBillingCounters();
    setBillingCounters(updated);
    return mainCounter;
  };

  const updateCbfAmounts = async (amounts: { C?: number | null; B?: number | null; F?: number | null }) => {
    const updated = await clothingDb.updateCbfAmounts(amounts);
    setSettings(updated);
    return updated;
  };

  const getCbfAmounts = async () => {
    return clothingDb.getCbfAmounts();
  };

  // Central Orders & Workstations
  const saveCentralOrder = async (order: CentralOrder) => {
    await clothingDb.saveCentralOrder(order);
    const updated = await clothingDb.getAllCentralOrders();
    setCentralOrders(updated);
  };

  const atomicBillCentralOrder = async (
    orderId: string,
    billingDetails: { staffName: string; counterId: string; gstPercent?: number }
  ) => {
    const res = await runScopedMutation(() =>
      clothingDb.atomicBillCentralOrder(orderId, billingDetails)
    );
    if (res.success) {
      await refreshScopedEntity('sales');
    }
    return res;
  };

  const atomicReverseCentralOrder = async (
    orderId: string,
    reason: string,
    staffName: string,
    counterId?: string
  ) => {
    const res = await runScopedMutation(() =>
      clothingDb.atomicReverseCentralOrder(orderId, reason, staffName, counterId)
    );
    if (res.success) {
      await refreshScopedEntity('sales');
    }
    return res;
  };

  const saveBillingCounter = async (counter: BillingCounter) => {
    await clothingDb.saveBillingCounter(counter);
    const updated = await clothingDb.getAllBillingCounters();
    setBillingCounters(updated);
  };

  // Suppliers (v2)
  const saveSupplier = async (supp: WholesaleSupplier) => {
    try {
      await clothingDb.saveSupplier(supp);
      const updated = await clothingDb.getAllSuppliers();
      setSuppliers(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save supplier' };
    }
  };

  const deleteSupplier = async (id: string) => {
    try {
      await clothingDb.deleteSupplier(id);
      const updated = await clothingDb.getAllSuppliers();
      setSuppliers(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to delete supplier' };
    }
  };

  // Expenses (v2)
  const saveExpense = async (exp: WholesaleExpense) => {
    try {
      await clothingDb.saveExpense(exp);
      const updated = await clothingDb.getAllExpenses();
      setExpenses(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save expense' };
    }
  };

  const deleteExpense = async (id: string) => {
    try {
      await clothingDb.deleteExpense(id);
      const updated = await clothingDb.getAllExpenses();
      setExpenses(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to delete expense' };
    }
  };

  // Categories (v2)
  const saveCategory = async (cat: WholesaleCategory) => {
    try {
      await clothingDb.saveCategory(cat);
      const updated = await clothingDb.getAllCategories();
      setCategories(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save category' };
    }
  };

  const deleteCategory = async (id: string) => {
    try {
      await clothingDb.deleteCategory(id);
      const updated = await clothingDb.getAllCategories();
      setCategories(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to delete category' };
    }
  };

  // Supplier Payments (A/P)
  const recordSupplierPayment = async (
    payment: Omit<SupplierPaymentRecord, 'id' | 'createdAt'>
  ) => {
    const res = await runScopedMutation(() => clothingDb.recordSupplierPayment(payment));
    if (res.success) {
      await refreshScopedEntity('supplierPayments');
    }
    return res;
  };

  // Customer Advances
  const recordCustomerAdvance = async (
    advance: Omit<CustomerAdvanceRecord, 'id' | 'createdAt' | 'status' | 'allocatedAmount' | 'remainingAmount' | 'allocatedInvoices'>
  ) => {
    const res = await runScopedMutation(() => clothingDb.recordCustomerAdvance(advance));
    if (res.success) {
      await refreshScopedEntity('customerAdvances');
    }
    return res;
  };

  const allocateCustomerAdvance = async (
    advanceId: string,
    invoiceNumber: string,
    amountToAllocate: number
  ) => {
    const matchedSale = sales.find((s) => s.invoiceNumber === invoiceNumber);
    const invoiceId = matchedSale ? matchedSale.id : invoiceNumber;
    const res = await runScopedMutation(() =>
      clothingDb.allocateCustomerAdvance(advanceId, invoiceId, invoiceNumber, amountToAllocate)
    );
    if (res.success) {
      await refreshScopedEntity('customerAdvances');
    }
    return res;
  };

  const validateBackupData = (backupData: any) => {
    return clothingDb.validateBackupData(backupData);
  };

  // Memoized Business Metrics (prevents duplicate calculations across tabs)
  const metrics = useMemo<BusinessMetrics>(() => {
    const todayStr = new Date().toISOString().slice(0, 10);

    let totalPieces = 0;
    let costValuation = 0;
    let retailValuation = 0;
    let lowStock = 0;
    const threshold = settings.defaultLowStockThreshold || 15;

    for (const p of products) {
      if (!p.isActive) continue;
      for (const v of p.variants) {
        const stock = Number(v.stock) || 0;
        totalPieces += stock;
        costValuation += stock * (Number(p.purchaseCost) || 0);
        retailValuation += stock * (Number(p.sellingPrice) || 0);
        const alertLimit = v.lowStockAlert !== undefined ? v.lowStockAlert : threshold;
        if (stock <= alertLimit) {
          lowStock++;
        }
      }
    }

    let todaySalesCount = 0;
    let todaySalesTotal = 0;
    let todaySalesCogs = 0;

    for (const s of sales) {
      if (s.status !== 'completed') continue;
      if (s.timestamp.slice(0, 10) === todayStr) {
        todaySalesCount++;
        todaySalesTotal += Number(s.grandTotal) || 0;
        for (const item of s.items) {
          todaySalesCogs += (Number(item.purchaseCostAtSale) || 0) * item.quantity;
        }
      }
    }

    let todayExpensesTotal = 0;
    for (const e of expenses) {
      if (e.date.slice(0, 10) === todayStr) {
        todayExpensesTotal += Number(e.amount) || 0;
      }
    }

    const todayGrossProfit = todaySalesTotal - todaySalesCogs;
    const todayNetProfit = todayGrossProfit - todayExpensesTotal;

    // Supplier Payables
    let totalSupplierPayable = 0;
    for (const sup of suppliers) {
      const payable = (Number(sup.openingBalanceNpr) || 0) + (Number(sup.totalPurchasedNpr) || 0) - (Number(sup.totalPaidNpr) || 0);
      if (payable > 0) totalSupplierPayable += payable;
    }

    // Customer Advances
    let totalCustomerAdvances = 0;
    for (const adv of customerAdvances) {
      if (adv.status !== 'refunded') {
        totalCustomerAdvances += Number(adv.remainingAmount) || 0;
      }
    }

    // Today cash collected
    let todayCashCollected = 0;
    for (const s of sales) {
      if (s.status === 'completed' && s.timestamp.slice(0, 10) === todayStr) {
        const paid = s.paymentStatus === 'paid' ? (Number(s.grandTotal) || 0) : (Number(s.amountPaid) || 0);
        todayCashCollected += paid;
      }
    }
    for (const adv of customerAdvances) {
      if (adv.createdAt?.slice(0, 10) === todayStr && adv.status !== 'refunded') {
        todayCashCollected += Number(adv.amount) || 0;
      }
    }

    return {
      totalInventoryPieces: totalPieces,
      totalInventoryCostValuation: costValuation,
      totalInventoryRetailValuation: retailValuation,
      lowStockCount: lowStock,
      todaySalesCount,
      todaySalesTotal,
      todayExpensesTotal,
      todayGrossProfit,
      todayNetProfit,
      totalSupplierPayable,
      totalCustomerAdvances,
      todayCashCollected,
    };
  }, [products, sales, expenses, suppliers, customerAdvances, settings.defaultLowStockThreshold]);

  // Accounting Module computed metrics & member payables (from real IndexedDB collections)
  const accountingSummary = useMemo(
    () =>
      computeAccountingSummary({
        allocations: packageAllocations,
        commissions: accountingCommissions,
        settlements: accountingSettlements,
        expenses,
        customers,
      }),
    [packageAllocations, accountingCommissions, accountingSettlements, expenses, customers]
  );

  // Accounting Module transactional wrappers
  const saveAccountingSettingsAction = async (
    nextSettings: Omit<AccountingSettings, 'id' | 'updatedAt'>,
    actor = 'Admin'
  ) => {
    const res = await runScopedMutation(() => clothingDb.saveAccountingSettings(nextSettings, actor));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const placeMemberInMatrixAction = async (
    customerId: string,
    sponsorCustomerId?: string | null,
    actor = 'Admin'
  ) => {
    const res = await runScopedMutation(() => clothingDb.placeMemberInMatrix(customerId, sponsorCustomerId, actor));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const recordPackageAllocationAction = async (params: {
    customerId: string;
    sourceType: 'cash_sale' | 'central_order' | 'direct_c_package';
    saleId?: string;
    invoiceNumber?: string;
    orderId?: string;
    orderNumber?: string;
    sourceKey?: string;
    notes?: string;
    actor?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.recordPackageAllocation(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const issueRapidMoneyAction = async (customerId: string, packageAllocationId: string, actor = 'Admin') => {
    const res = await runScopedMutation(() => clothingDb.issueRapidMoney(customerId, packageAllocationId, actor));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const distributeMatrixCommissionAction = async (
    packageAllocationId: string,
    actor = 'Admin',
    options?: { treeId?: string; transactionDate?: string }
  ) => {
    const res = await runScopedMutation(() =>
      clothingDb.distributeMatrixCommission(packageAllocationId, actor, options)
    );
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const recordAccountingSettlementAction = async (params: {
    targetType: AccountingSettlementTarget;
    customerId?: string;
    amount: number;
    paymentMethod: 'bank_transfer' | 'cash' | 'fonepay_qr' | 'cheque' | 'tax_challan';
    referenceNumber: string;
    notes?: string;
    idempotencyKey?: string;
    actor?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.recordAccountingSettlement(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const saveMatrixTreeConfigAction = async (
    config: Omit<MatrixTreeConfig, 'createdAt' | 'updatedAt'> & { createdAt?: string },
    actor = 'Admin'
  ) => {
    const res = await runScopedMutation(() => clothingDb.saveMatrixTreeConfig(config, actor));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const placeMemberInMatrixAdvancedAction = async (params: {
    treeId?: string;
    customerId: string;
    sponsorCustomerId?: string | null;
    parentCustomerId?: string | null;
    positionIndex?: number | null;
    placementMode?: 'manual' | 'automatic_bfs';
    isTreeHead?: boolean;
    actor?: string;
    reason?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.placeMemberInMatrixAdvanced(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const moveMemberPlacementAction = async (params: {
    treeId?: string;
    customerId: string;
    newParentCustomerId: string | null;
    newPositionIndex: number;
    newSponsorCustomerId?: string | null;
    reason: string;
    actor: string;
    authorizationConfirmed: boolean;
  }) => {
    const res = await runScopedMutation(() => clothingDb.moveMemberPlacement(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const createMemberAndPlaceInTreeAction = async (params: {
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
  }) => {
    const res = await runScopedMutation(() => clothingDb.createMemberAndPlaceInTree(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const saveCommissionRuleConfigAction = async (params: {
    config: Omit<CommissionRuleConfig, 'id' | 'version' | 'updatedAt' | 'updatedBy'>;
    effectiveDate: string;
    reason: string;
    actor?: string;
    acknowledgePoolOverflow?: boolean;
  }) => {
    const res = await runScopedMutation(() => clothingDb.saveCommissionRuleConfig(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const reassignTreeHeadAction = async (params: {
    treeId?: string;
    newHeadCustomerId: string;
    reason: string;
    actor?: string;
    authorizationConfirmed: boolean;
  }) => {
    const res = await runScopedMutation(() => clothingDb.reassignTreeHead(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  // V8 Actions
  const saveBusinessRuleConfigAction = async (params: {
    config: BusinessRuleConfig;
    actor?: string;
    changeNotes?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.saveBusinessRuleConfig(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const recordPackageAllocationForPackageAction = async (params: {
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
  }) => {
    const res = await runScopedMutation(() => clothingDb.recordPackageAllocationForPackage(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const recalculateCustomerCRankAction = async (customerId: string) => {
    const res = await runScopedMutation(() => clothingDb.recalculateCustomerCRank(customerId));
    await refreshScopedEntity('customers');
    return res;
  };

  const placeMemberInBinaryTreeAction = async (params: {
    customerId: string;
    parentNodeId: string | null;
    side: 'ROOT' | 'L' | 'R';
    sponsorCustomerId?: string | null;
    actor?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.placeMemberInBinaryTree(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const runBinaryMatchingForPackageAction = async (packageAllocationId: string, actor = 'Admin') => {
    const res = await runScopedMutation(() => clothingDb.runBinaryMatchingForPackage(packageAllocationId, actor));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const approveCommissionRecordsAction = async (commissionIds: string[], actor = 'Admin') => {
    const res = await runScopedMutation(() => clothingDb.approveCommissionRecords(commissionIds, actor));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const releaseMonthlyCommissionsAction = async (params: {
    customerId?: string;
    actor?: string;
    issueTokens?: boolean;
  }) => {
    const res = await runScopedMutation(() => clothingDb.releaseMonthlyCommissions(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const recordCommissionAdjustmentAction = async (params: {
    customerId: string;
    adjustmentType: 'credit' | 'debit';
    amount: number;
    reason: string;
    walletStageTarget?: 'pending' | 'approved' | 'released';
    actor?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.recordCommissionAdjustment(params));
    if (res.success) await refreshScopedEntity('accounting');
    return res;
  };

  const getOrInitGpgStateAction = async (customerId: string, monthKey?: string) => {
    const res = await clothingDb.getOrInitGpgState(customerId, monthKey);
    await refreshScopedEntity('gpgMonthlyStates');
    return res;
  };

  const requestGpgNextMonthSwitchAction = async (
    customerId: string,
    nextMode: 'personal' | 'team',
    currentMonthKey?: string
  ) => {
    const res = await runScopedMutation(() => clothingDb.requestGpgNextMonthSwitch(customerId, nextMode, currentMonthKey));
    if (res.success) await refreshScopedEntity('gpgMonthlyStates');
    return res;
  };

  const creditGpgQualificationVolumeAction = async (params: {
    customerId: string;
    volumeInr: number;
    monthKey?: string;
    actor?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.creditGpgQualificationVolume(params));
    if (res.success) await refreshScopedEntity('gpgMonthlyStates');
    return res;
  };

  const issueTokensToCustomerAction = async (params: {
    customerId: string;
    tokens: number;
    reason?: string;
    actor?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.issueTokensToCustomer(params));
    if (res.success) await refreshScopedEntity('tokenWallets');
    return res;
  };

  const createTokenCashCounterVoucherAction = async (params: { customerId: string; tokensRequested: number }) => {
    const res = await runScopedMutation(() => clothingDb.createTokenCashCounterVoucher(params));
    if (res.success) await refreshScopedEntity('tokenWallets');
    return res;
  };

  const redeemTokenVoucherAtCashCounterAction = async (params: {
    voucherCodeOrId: string;
    staffName: string;
    counterReference?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.redeemTokenVoucherAtCashCounter(params));
    if (res.success) await refreshScopedEntity('tokenWallets');
    return res;
  };

  const ensureCustomerEntitlementAction = async (customerId: string, packageType?: CustomerCategory) => {
    const res = await clothingDb.ensureCustomerEntitlement(customerId, packageType);
    await refreshScopedEntity('entitlementLedgers');
    return res;
  };

  const submitPendingCentralOrderAction = async (
    orderDraft: Omit<CentralOrder, 'orderNumber' | 'status'> & { orderNumber?: string }
  ) => {
    const res = await runScopedMutation(() => clothingDb.submitPendingCentralOrder(orderDraft));
    if (res.success) await refreshScopedEntity('centralOrders');
    return res;
  };

  const customerCancelPendingOrderAction = async (orderId: string, customerId: string, reason?: string) => {
    const res = await runScopedMutation(() => clothingDb.customerCancelPendingOrder(orderId, customerId, reason));
    if (res.success) await refreshScopedEntity('centralOrders');
    return res;
  };

  const adminApproveCentralOrderAction = async (params: {
    orderId: string;
    items?: CentralOrderItem[];
    actor?: string;
    assignOfficialOrderNumber?: boolean;
  }) => {
    const res = await runScopedMutation(() => clothingDb.adminApproveCentralOrder(params));
    if (res.success) {
      await refreshScopedEntity('centralOrders');
      await refreshScopedEntity('entitlementLedgers');
    }
    return res;
  };

  const adminDispatchCentralOrderAction = async (params: {
    orderId: string;
    roleLock: 'main_admin';
    staffName: string;
    counterId?: string;
    transporterName?: string;
    trackingNumber?: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.adminDispatchCentralOrder(params));
    if (res.success) {
      await refreshScopedEntity('sales');
      await refreshScopedEntity('entitlementLedgers');
    }
    return res;
  };

  const markOrderDigitalBillSeenAction = async (orderId: string) => {
    await runScopedMutation(() => clothingDb.markOrderDigitalBillSeen(orderId));
    await refreshScopedEntity('centralOrders');
  };

  const saveTradeInquiryAction = async (params: {
    businessName: string;
    contactName: string;
    phone: string;
    email?: string;
    city: string;
    message: string;
  }) => {
    const res = await runScopedMutation(() => clothingDb.saveTradeInquiry(params));
    if (res.success) await refreshScopedEntity('tradeInquiries');
    return res;
  };

  const lockApp = useCallback(() => setIsAppLocked(true), []);

  const contextValue = useMemo<ClothingWholesaleContextType>(
    () => ({
      isOnline,
      isDbReady,
      isAdminDataLoaded,
      dbError,
      products,
      sales,
      purchases,
      stockMovements,
      customers,
      suppliers,
      supplierPayments,
      customerAdvances,
      expenses,
      categories,
      serialUsers,
      serialCounters,
      centralOrders,
      billingCounters,
      settings,
      metrics,
      accountingSettings,
      packageAllocations,
      matrixPlacements,
      accountingCommissions,
      accountingSettlements,
      accountingAuditLogs,
      accountingMetrics: accountingSummary.metrics,
      memberPayables: accountingSummary.memberPayables,
      matrixTrees,
      matrixPlacementHistory,
      commissionRuleConfig,
      commissionConfigHistory,
      businessRuleConfig,
      businessRuleHistory,
      binaryNodes,
      binaryMatchLogs,
      commissionAdjustments,
      gpgMonthlyStates,
      tokenWallets,
      tokenVouchers,
      entitlementLedgers,
      tradeInquiries,
      refreshAllData,
      ensureAdminDataLoaded,
      saveProduct,
      deleteProduct,
      adjustVariantStock,
      recordPurchase,
      processCashSale,
      reverseSale,
      recordBillPayment,
      saveCustomer,
      deleteCustomer,
      createCustomerWithSerial,
      setCustomerAccessStatus,
      approveCustomer,
      rejectCustomer,
      suspendCustomer,
      reactivateCustomer,
      deactivateCustomer: deactivateCustomerAction,
      requestCustomerReactivation: requestCustomerReactivationAction,
      approveCustomerReactivation: approveCustomerReactivationAction,
      archiveCustomer,
      unarchiveCustomer,
      detectBackupCollisions,
      consolidateDesignatedPosCounter,
      updateCbfAmounts,
      getCbfAmounts,
      saveCentralOrder,
      atomicBillCentralOrder,
      atomicReverseCentralOrder,
      saveBillingCounter,
      saveSupplier,
      deleteSupplier,
      recordSupplierPayment,
      recordCustomerAdvance,
      allocateCustomerAdvance,
      saveExpense,
      deleteExpense,
      saveCategory,
      deleteCategory,
      updateSettings,
      isAppLocked,
      lockApp,
      unlockWithPin,
      setOwnerPin,
      removeOwnerPin,
      exportJsonBackup,
      validateBackupData,
      restoreJsonBackup,
      exportProductsCsv,
      exportSalesCsv,
      exportInventoryCsv,
      saveAccountingSettings: saveAccountingSettingsAction,
      placeMemberInMatrix: placeMemberInMatrixAction,
      recordPackageAllocation: recordPackageAllocationAction,
      issueRapidMoney: issueRapidMoneyAction,
      distributeMatrixCommission: distributeMatrixCommissionAction,
      recordAccountingSettlement: recordAccountingSettlementAction,
      saveMatrixTreeConfig: saveMatrixTreeConfigAction,
      placeMemberInMatrixAdvanced: placeMemberInMatrixAdvancedAction,
      moveMemberPlacement: moveMemberPlacementAction,
      createMemberAndPlaceInTree: createMemberAndPlaceInTreeAction,
      saveCommissionRuleConfig: saveCommissionRuleConfigAction,
      reassignTreeHead: reassignTreeHeadAction,
      saveBusinessRuleConfig: saveBusinessRuleConfigAction,
      recordPackageAllocationForPackage: recordPackageAllocationForPackageAction,
      recalculateCustomerCRank: recalculateCustomerCRankAction,
      placeMemberInBinaryTree: placeMemberInBinaryTreeAction,
      runBinaryMatchingForPackage: runBinaryMatchingForPackageAction,
      approveCommissionRecords: approveCommissionRecordsAction,
      releaseMonthlyCommissions: releaseMonthlyCommissionsAction,
      recordCommissionAdjustment: recordCommissionAdjustmentAction,
      getOrInitGpgState: getOrInitGpgStateAction,
      requestGpgNextMonthSwitch: requestGpgNextMonthSwitchAction,
      creditGpgQualificationVolume: creditGpgQualificationVolumeAction,
      issueTokensToCustomer: issueTokensToCustomerAction,
      createTokenCashCounterVoucher: createTokenCashCounterVoucherAction,
      redeemTokenVoucherAtCashCounter: redeemTokenVoucherAtCashCounterAction,
      ensureCustomerEntitlement: ensureCustomerEntitlementAction,
      submitPendingCentralOrder: submitPendingCentralOrderAction,
      customerCancelPendingOrder: customerCancelPendingOrderAction,
      adminApproveCentralOrder: adminApproveCentralOrderAction,
      adminDispatchCentralOrder: adminDispatchCentralOrderAction,
      markOrderDigitalBillSeen: markOrderDigitalBillSeenAction,
      saveTradeInquiry: saveTradeInquiryAction,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isOnline,
      isDbReady,
      isAdminDataLoaded,
      dbError,
      products,
      sales,
      purchases,
      stockMovements,
      customers,
      suppliers,
      supplierPayments,
      customerAdvances,
      expenses,
      categories,
      serialUsers,
      serialCounters,
      centralOrders,
      billingCounters,
      settings,
      metrics,
      accountingSettings,
      packageAllocations,
      matrixPlacements,
      accountingCommissions,
      accountingSettlements,
      accountingAuditLogs,
      accountingSummary,
      matrixTrees,
      matrixPlacementHistory,
      commissionRuleConfig,
      commissionConfigHistory,
      businessRuleConfig,
      businessRuleHistory,
      binaryNodes,
      binaryMatchLogs,
      commissionAdjustments,
      gpgMonthlyStates,
      tokenWallets,
      tokenVouchers,
      entitlementLedgers,
      tradeInquiries,
      isAppLocked,
      refreshAllData,
      ensureAdminDataLoaded,
      lockApp,
    ]
  );

  return (
    <ClothingWholesaleContext.Provider value={contextValue}>
      {children}
    </ClothingWholesaleContext.Provider>
  );
};

export const useClothingWholesale = () => {
  const context = useContext(ClothingWholesaleContext);
  if (!context) {
    throw new Error('useClothingWholesale must be used within a ClothingWholesaleProvider');
  }
  return context;
};
