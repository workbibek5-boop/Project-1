/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// ============================================================================
// ROLES & ACCESS CONTROL
// ============================================================================

export type UserRole =
  | 'owner'
  | 'admin'
  | 'inventory_manager'
  | 'sales_staff'
  | 'accounts_staff'
  | 'dispatch_staff'
  | 'customer';

export type CustomerCategory = 'C' | 'B' | 'F';

export type AccountStatus =
  | 'pending'
  | 'active'
  | 'inactive'
  | 'deactivated'
  | 'suspended'
  | 'reactivation_pending'
  | 'reactivation_approved'
  | 'rejected';

export interface RolePermissions {
  canManageProducts: boolean;
  canViewCostPrices: boolean;
  canManageInventory: boolean;
  canApproveCustomers: boolean;
  canChangeCustomerCategory: boolean;
  canReviewOrders: boolean;
  canApproveOrders: boolean;
  canVerifyPayments: boolean;
  canGenerateInvoices: boolean;
  canManageDispatch: boolean;
  canViewLedger: boolean;
  canModifyLedger: boolean;
  canManageStaff: boolean;
  canModifyCompanySettings: boolean;
  canViewAuditLogs: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  owner: {
    canManageProducts: true,
    canViewCostPrices: true,
    canManageInventory: true,
    canApproveCustomers: true,
    canChangeCustomerCategory: true,
    canReviewOrders: true,
    canApproveOrders: true,
    canVerifyPayments: true,
    canGenerateInvoices: true,
    canManageDispatch: true,
    canViewLedger: true,
    canModifyLedger: true,
    canManageStaff: true,
    canModifyCompanySettings: true,
    canViewAuditLogs: true,
  },
  admin: {
    canManageProducts: true,
    canViewCostPrices: true,
    canManageInventory: true,
    canApproveCustomers: true,
    canChangeCustomerCategory: true,
    canReviewOrders: true,
    canApproveOrders: true,
    canVerifyPayments: true,
    canGenerateInvoices: true,
    canManageDispatch: true,
    canViewLedger: true,
    canModifyLedger: false,
    canManageStaff: false,
    canModifyCompanySettings: false,
    canViewAuditLogs: true,
  },
  inventory_manager: {
    canManageProducts: true,
    canViewCostPrices: false,
    canManageInventory: true,
    canApproveCustomers: false,
    canChangeCustomerCategory: false,
    canReviewOrders: false,
    canApproveOrders: false,
    canVerifyPayments: false,
    canGenerateInvoices: false,
    canManageDispatch: true,
    canViewLedger: false,
    canModifyLedger: false,
    canManageStaff: false,
    canModifyCompanySettings: false,
    canViewAuditLogs: false,
  },
  sales_staff: {
    canManageProducts: false,
    canViewCostPrices: false,
    canManageInventory: false,
    canApproveCustomers: true,
    canChangeCustomerCategory: false,
    canReviewOrders: true,
    canApproveOrders: true,
    canVerifyPayments: false,
    canGenerateInvoices: true,
    canManageDispatch: false,
    canViewLedger: false,
    canModifyLedger: false,
    canManageStaff: false,
    canModifyCompanySettings: false,
    canViewAuditLogs: false,
  },
  accounts_staff: {
    canManageProducts: false,
    canViewCostPrices: true,
    canManageInventory: false,
    canApproveCustomers: false,
    canChangeCustomerCategory: false,
    canReviewOrders: false,
    canApproveOrders: false,
    canVerifyPayments: true,
    canGenerateInvoices: true,
    canManageDispatch: false,
    canViewLedger: true,
    canModifyLedger: true,
    canManageStaff: false,
    canModifyCompanySettings: false,
    canViewAuditLogs: true,
  },
  dispatch_staff: {
    canManageProducts: false,
    canViewCostPrices: false,
    canManageInventory: false,
    canApproveCustomers: false,
    canChangeCustomerCategory: false,
    canReviewOrders: false,
    canApproveOrders: false,
    canVerifyPayments: false,
    canGenerateInvoices: false,
    canManageDispatch: true,
    canViewLedger: false,
    canModifyLedger: false,
    canManageStaff: false,
    canModifyCompanySettings: false,
    canViewAuditLogs: false,
  },
  customer: {
    canManageProducts: false,
    canViewCostPrices: false,
    canManageInventory: false,
    canApproveCustomers: false,
    canChangeCustomerCategory: false,
    canReviewOrders: false,
    canApproveOrders: false,
    canVerifyPayments: false,
    canGenerateInvoices: false,
    canManageDispatch: false,
    canViewLedger: false,
    canModifyLedger: false,
    canManageStaff: false,
    canModifyCompanySettings: false,
    canViewAuditLogs: false,
  },
};

// ============================================================================
// CATEGORY LIMITS (NPR)
// ============================================================================

export const DEFAULT_CATEGORY_LIMITS: Record<CustomerCategory, number> = {
  C: 200000, // NPR 200,000 max order value
  B: 75000,  // NPR 75,000 max order value
  F: 35000,  // NPR 35,000 max order value
};

// ============================================================================
// USER & CUSTOMER PROFILES
// ============================================================================

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

export interface CustomerProfile {
  id: string;
  uid: string;
  name: string;
  email: string;
  phone: string;
  businessName: string;
  businessAddress: string;
  panVatNumber?: string;
  licenseNumber?: string;
  category: CustomerCategory;
  pricingCategory?: 'cat1' | 'cat2' | 'cat3';
  packageRank?: string;
  customerCategory?: string;
  status: AccountStatus;
  serialNumber?: string;
  fourDigitCode?: string;
  createdAt: string;
  updatedAt?: string;
  staffNotes?: string;
  approvedBy?: string;
  approvedAt?: string;
}

// ============================================================================
// PRODUCTS & INVENTORY
// ============================================================================

export type GarmentCategory =
  | 'Formal Shirts'
  | 'Casual & Flannel Shirts'
  | 'Denim Jeans & Trousers'
  | 'Hoodies & Sweatshirts'
  | 'Knitwear & Sweaters'
  | 'T-Shirts & Polos'
  | 'Traditional & Kurtis'
  | 'Jackets & Outerwear';

export interface ProductVariant {
  id: string;
  size: string;
  color: string;
  design?: string;
  sku: string;
  barcode?: string;
  stock: number;
  lowStockAlert?: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: GarmentCategory | string;
  department?: string;
  productType?: 'Formal' | 'Casual' | 'Ethnic';
  images: string[];
  wholesalePriceNpr: number;
  categoryPrices?: { cat1?: number; cat2?: number; cat3?: number };
  costPriceNpr?: number; // Restricted to authorized staff (owner, accounts)
  gstRate?: number;
  availableStock: number;
  minOrderQuantity: number; // e.g., pack of 10 or 12
  maxOrderQuantity?: number;
  purchaseLimitCap?: number;
  fabricComposition: string; // e.g., "100% Combed Cotton, 220 GSM"
  sizeRun: string; // e.g., "S, M, L, XL, XXL (ratio 1:2:2:2:1)"
  colorVariants: string[];
  variants?: ProductVariant[];
  isActive: boolean;
  isFeatured?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  type: 'inbound' | 'outbound_order' | 'adjustment' | 'return';
  quantityDelta: number;
  stockBefore: number;
  stockAfter: number;
  referenceId?: string; // Order ID or Supplier Invoice
  reason: string;
  performedBy: string;
  timestamp: string;
}

// ============================================================================
// ORDERS & ITEMS
// ============================================================================

export type OrderStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'awaiting_payment'
  | 'payment_verification_pending'
  | 'paid'
  | 'preparing'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export interface OrderItem {
  productId: string;
  sku: string;
  productName: string;
  unitPriceNpr: number;
  quantityPacks: number;
  packSize: number; // e.g., 10 garments per pack
  totalGarments: number;
  lineTotalNpr: number;
}

export interface Order {
  id: string;
  orderNumber: string; // e.g. ORD-2026-00101
  customerId: string;
  customerName: string;
  businessName: string;
  customerCategory: CustomerCategory;
  categoryLimitNpr: number;
  items: OrderItem[];
  subtotalNpr: number;
  discountNpr: number;
  taxNpr: number; // VAT if configured
  totalNpr: number;
  status: OrderStatus;
  shippingAddress: string;
  contactPhone: string;
  notes?: string;
  staffNotes?: string;
  rejectionReason?: string;
  paymentClaimId?: string;
  invoiceId?: string;
  createdAt: string;
  updatedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
}

// ============================================================================
// PAYMENTS & QR VERIFICATION
// ============================================================================

export type PaymentVerificationStatus = 'pending' | 'verified' | 'rejected';

export interface PaymentClaim {
  id: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerBusinessName: string;
  amountClaimedNpr: number;
  paymentMethod: 'fonepay_qr' | 'bank_transfer' | 'esewa' | 'khalti' | 'cash_deposit';
  paymentReference: string; // e.g., Bank transaction ID or Fonepay reference
  paymentDate: string;
  proofDocumentUrl?: string; // Private screenshot or deposit slip
  verificationStatus: PaymentVerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  verificationNotes?: string;
  createdAt: string;
}

// ============================================================================
// INVOICES & DISPATCH
// ============================================================================

export interface Invoice {
  id: string;
  invoiceNumber: string; // e.g. INV-2026-0042
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerBusinessName: string;
  customerAddress: string;
  panVatNumber?: string;
  issueDate: string;
  dueDate: string;
  items: OrderItem[];
  subtotalNpr: number;
  discountNpr: number;
  vatRatePercent: number;
  vatAmountNpr: number;
  totalNpr: number;
  paymentStatus: 'unpaid' | 'paid';
  generatedBy: string;
  notes?: string;
}

export interface DispatchRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  invoiceId?: string;
  customerBusinessName: string;
  destinationAddress: string;
  transporterName: string; // e.g. Sundar Yatayat, City Cargo, Pathao Freight
  trackingOrBiltyNumber: string; // Cargo bilty receipt number
  driverPhone?: string;
  totalCartons: number;
  dispatchDate: string;
  estimatedArrival?: string;
  status: 'packed' | 'in_transit' | 'delivered';
  dispatchedBy: string;
  notes?: string;
}

// ============================================================================
// RESTRICTED ACCOUNTING LEDGER
// ============================================================================

export type LedgerEntryType =
  | 'income'
  | 'expense'
  | 'customer_receivable'
  | 'supplier_payable'
  | 'adjustment';

export interface LedgerEntry {
  id: string;
  entryType: LedgerEntryType;
  amountNpr: number;
  accountCategory: string; // e.g. "Fabric Procurement", "Sales Revenue", "Freight", "Operational Expense"
  referenceNumber: string; // Invoice / Bilty / Voucher number
  partyName: string; // Customer, Textile Mill, Transporter
  transactionDate: string;
  recordedBy: string;
  notes: string;
  isReversed?: boolean;
  reversalReason?: string;
  createdAt: string;
}

// ============================================================================
// DISTRIBUTOR / MEMBER HIERARCHY
// ============================================================================

export interface DistributorMember {
  id: string;
  code: string; // e.g., DIST-NP-01
  fullName: string;
  businessName: string;
  territory: string; // e.g., Pokhara & Western Region, Biratnagar, Narayangarh
  parentMemberId?: string;
  level: number; // 1 = Primary Regional Distributor, 2 = District Partner, 3 = Local Wholesaler
  status: 'active' | 'suspended';
  contactPhone: string;
  joinedDate: string;
  totalOrdersAllocated: number;
  totalVolumeNpr: number;
}

// ============================================================================
// COMPANY SETTINGS & AUDIT
// ============================================================================

export interface CompanySettings {
  businessName: string;
  temporaryDisplayName: string;
  legalEntityName: string;
  panVatNumber: string;
  registeredAddress: string;
  primaryPhone: string;
  supportEmail: string;
  currencyCode: 'NPR' | 'INR';
  currencySymbol: 'रू' | 'NPR' | '₹';
  defaultVatPercent: number; // 13% standard in Nepal (or 0% exempt wholesale)
  applyLimitBeforeTax: boolean;
  categoryLimits: Record<CustomerCategory, number>;
  qrPaymentImageUrl: string;
  bankAccountDetails: {
    bankName: string;
    accountName: string;
    accountNumber: string;
    branch: string;
  };
  announcements: Array<{
    id: string;
    title: string;
    content: string;
    date: string;
    isImportant: boolean;
  }>;
  upcomingPlans: Array<{
    id: string;
    title: string;
    season: string;
    description: string;
    expectedDate: string;
  }>;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actorId: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  entityType: 'product' | 'inventory' | 'customer' | 'order' | 'payment' | 'invoice' | 'dispatch' | 'ledger' | 'settings' | 'serial_user';
  entityId: string;
  details: string;
}

// ============================================================================
// SERIAL AUTHENTICATION & CBF USER ACCOUNTS
// ============================================================================

export interface TreeLineHeadConfig {
  id: string;
  headUserId?: string; // Optional linked customer / serial user id
  headCode: string; // e.g. 'COMPANY' or Admin-assigned Tree-Line Head code
  headName: string; // Display name for the Tree-Line Head
  allowedAlphabets: string[]; // Strictly Admin-configured permitted alphabets (no invented defaults)
  updatedAt: string;
}

export interface SerialUserAccount {
  id: string;
  userNumber: string; // e.g. C-10023, B-20045, F-30018
  customerId: string;
  customerName: string;
  businessName: string;
  phone: string;
  email: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  alternatePhone?: string;
  nomineeName?: string;
  profileCompletedAt?: string;
  profileCompleted?: boolean;
  category: CustomerCategory;
  packageRank?: string; // Separated package/rank field (backward-compatible with category)
  customerCategory?: string; // Separated customer category field
  pricingCategory?: 'cat1' | 'cat2' | 'cat3'; // Assigned confidential rate tier
  treeLineHeadId?: string; // Assigned tree-line head customer ID
  treeLineHeadCode?: string; // Assigned tree-line head code / serial
  treeLineHeadName?: string; // Assigned tree-line head display name
  treeLineAlphabet?: string; // Admin-selected Tree-Line Alphabet (belongs to selected Tree-Line Head)
  paymentVerified?: boolean; // Persisted Admin payment verification flag
  paymentVerifiedAt?: string;
  paymentVerifiedBy?: string;
  profilePhotoUrl?: string; // Optional profile photo data URL
  status: 'active' | 'pending_activation' | 'active_pending_password_change' | 'inactive' | 'suspended' | 'revoked';
  accountRole?: 'customer' | 'admin' | 'employee';
  employeeId?: string;
  username?: string;
  department?: string;
  employeeRole?: string;
  mustChangePassword?: boolean;
  createdBy?: string;
  lastLoginAt?: string;
  passwordHash: string; // Salted hash (never plaintext)
  salt: string;
  activationCode?: string; // One-time token to set initial password
  tempResetToken?: string;
  lastLogin?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// STOREFRONT WISHLIST (PER-USER PRIVATE)
// ============================================================================

export interface StorefrontWishlistItem {
  id: string;
  userNumber: string; // Private to this authenticated user number
  productId: string;
  productName: string;
  sku: string;
  category: string;
  imageUrl?: string;
  fabric?: string;
  selectedSize?: string;
  selectedColor?: string;
  selectedVariantId?: string;
  notes?: string;
  addedAt: string;
}

// ============================================================================
// CENTRAL ORDERS & ATOMIC INVENTORY BILLING
// ============================================================================

export type CentralOrderStatus =
  | 'Pending'
  | 'Submitted'
  | 'Pending Approval'
  | 'Approved'
  | 'Billed'
  | 'Ready for Dispatch'
  | 'Partially Dispatched'
  | 'Dispatched'
  | 'Closed'
  | 'Completed'
  | 'Rejected'
  | 'Cancelled';

export interface CentralOrderItem {
  id: string;
  productId: string;
  variantId?: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  designStyleCode?: string;
  unit: string;
  requestedQuantity: number;
  approvedQuantity: number;
  billedQuantity: number;
  unitPrice: number;
  lineTotal: number;
  availableStock?: number;
}

export interface CentralOrderAuditEntry {
  timestamp: string;
  action: string;
  performedBy: string;
  counterId?: string;
  details: string;
}

export interface CentralOrder {
  id: string;
  orderNumber: string; // e.g. ORD-2026-00101
  userNumber: string; // Issued User/Serial Number (e.g. C-10023)
  customerId: string;
  customerName: string;
  businessName: string;
  customerCategory: CustomerCategory; // Strict C / B / F validation
  status: CentralOrderStatus;
  submissionDate: string;
  shippingAddress: string;
  contactPhone: string;
  customerNotes?: string;
  staffNotes?: string;
  items: CentralOrderItem[];
  subtotal: number;
  gstPercent: number;
  gstAmount: number;
  grandTotal: number;
  invoiceNumber?: string;
  billedDate?: string;
  billedByStaff?: string;
  billingCounterId?: string;
  approvedByStaff?: string;
  approvedDate?: string;
  dispatchedDate?: string;
  trackingNumber?: string;
  transporterName?: string;
  rejectionReason?: string;
  customerCancelReason?: string;
  cancelledByCustomerAt?: string;
  dispatchDeducted?: boolean;
  dispatchDeductedAt?: string;
  entitlementApplied?: boolean;
  /** Optional caller idempotency key to prevent duplicate reservations on retries. */
  idempotencyKey?: string;
  /** True when value/qty was atomically reserved upon Pending order submission. */
  entitlementReserved?: boolean;
  entitlementReservedAmount?: number;
  entitlementReservedQty?: number;
  /** Cumulative amount/qty already transferred from Reserved -> Used via dispatch/partial dispatch. */
  dispatchedAmount?: number;
  dispatchedQty?: number;
  remainingClosedAt?: string;
  remainingClosedReason?: string;
  digitalBillIssuedAt?: string;
  digitalBillSeenAt?: string;
  auditTrail: CentralOrderAuditEntry[];
}

// ============================================================================
// CENTRAL BILLING WORKSTATIONS & AUDIT
// ============================================================================

export interface BillingCounter {
  id: string;
  code: string; // e.g. COUNTER-01, COUNTER-02, COUNTER-03
  name: string;
  location: string;
  isOnline: boolean;
  lastActive: string;
}

export interface SerialCounterRecord {
  category: CustomerCategory;
  lastNumber: number;
  updatedAt: string;
}

export interface CbfAmountsConfig {
  C: number | null;
  B: number | null;
  F: number | null;
}

// ============================================================================
// ADMIN ACCOUNTING MODULE TYPES (C-PACKAGE, MATRIX, RAPID MONEY, GOV DEDUCTION)
// ============================================================================

export type AccountingSectionId =
  | 'dashboard'
  | 'package_allocation'
  | 'commission_pool'
  | 'rapid_money'
  | 'matrix_commission'
  | 'gov_deduction'
  | 'member_payables'
  | 'gov_tax_payable'
  | 'company_profit'
  | 'operating_expenses'
  | 'payment_settlement'
  | 'accounting_reports'
  | 'accounting_settings';

export interface MatrixLevelRateConfig {
  level: number; // 1 to 8
  amount: number; // Configurable commission amount (INR) per C Package allocation
  isActive: boolean;
}

export interface AccountingSettings {
  id: 'main';
  cPackagePriceBeforeGst: number; // Default 101000
  productStockCostAllocation: number; // Default 40400 (40% confirmed example)
  commissionPoolAllocation: number; // Default 38770 (RM 20860 + Direct Upline 17910)
  companyProfitAllocation: number; // Default 0 (pending approval)
  unallocatedReserveAllocation?: number; // Default 21830 LOCKED unallocated hold
  directUplineAmount?: number; // Default 17910 (paid strictly to Sponsor)
  gstPercent: number; // Default 12 (pending tax confirmation)
  rapidMoneyAmount: number; // Default 20860 (exempt from TDS, once to buyer)
  govDeductionPercent: number; // Default 11.11 (pending 10% vs 11.11% confirmation)
  matrixMaxDirectPositions: number; // Default 4 (single-line matrix with BFS spillover)
  passUpMissingLevelsToUpperEligible: boolean; // Default true
  passUpUnreachedBeyondRootToTopEligible: boolean; // Default false
  matrixLevelRates: MatrixLevelRateConfig[]; // Levels 1-8 configurable rates
  updatedAt: string;
  updatedBy?: string;
}

export interface PackageAllocationRecord {
  id: string;
  allocationNumber: string; // e.g. PKG-2026-0001
  sourceKey: string; // Idempotency key: e.g. sale:<saleId>, order:<orderId>, or manual:<unique>
  sourceType: 'cash_sale' | 'central_order' | 'direct_c_package';
  saleId?: string;
  invoiceNumber?: string;
  orderId?: string;
  orderNumber?: string;
  customerId: string;
  customerSerial: string;
  customerName: string;
  packageType: CustomerCategory;
  packageUpgradeFrom?: CustomerCategory;
  upgradeDeltaAmount?: number;
  basePriceBeforeGst: number; // 101000 for C (or F/B configured)
  gstPercent: number; // 12
  gstAmount: number; // 12120
  grossTotalWithGst: number; // 113120
  stockCostAllocation: number; // 40400 for C, 14000 for B, 2800 for F (40%)
  commissionPoolAllocation: number; // Configurable pool allocation
  companyProfitAllocation: number; // Confirmed profit allocation (0 until approved)
  unallocatedReserveAllocation?: number; // Locked unallocated hold (₹21,830 for C)
  directUplineAmount?: number; // Sponsor Direct Upline share (₹17,910 for C)
  rapidMoneyIssued: boolean;
  matrixDistributed: boolean;
  binaryMatched?: boolean; // Legacy read-only historical flag
  binaryBvCredit?: number; // Legacy read-only historical BV
  tokenIssued?: number;
  ruleVersionApplied?: number;
  effectiveDateApplied?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface MatrixPlacementNode {
  id: string; // `${treeId}::${customerId}` or customerId for legacy 'main' tree
  treeId?: string; // Defaults to 'main'
  customerId: string;
  customerSerial: string;
  customerName: string;
  customerCategory: CustomerCategory;
  positionNumber: number; // Global single-line placement sequence 1, 2, 3...
  positionIndex?: number; // 1-based slot position under parent (1..positionsPerParent)
  parentCustomerId: string | null;
  parentSerial?: string;
  parentName?: string;
  sponsorCustomerId?: string | null;
  sponsorSerial?: string;
  sponsorName?: string;
  childCustomerIds: string[]; // Dynamic capacity governed by MatrixTreeConfig.positionsPerParent
  depth: number; // 0 for root/head
  branchPath?: string; // e.g., 'ROOT', 'B1', 'B1.2'
  rootBranchLabel?: string; // e.g., 'Root', 'Branch 1', 'Branch 2'
  isEligible: boolean;
  placedAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type AccountingCommissionType = 'rapid_money' | 'matrix';

export interface AccountingCommissionRecord {
  id: string;
  idempotencyKey: string; // Prevents duplicate rapid money or duplicate level payout per allocation
  commissionType: AccountingCommissionType;
  packageAllocationId: string;
  allocationNumber: string;
  sourceCustomerId: string;
  sourceCustomerSerial: string;
  sourceCustomerName: string;
  recipientCustomerId: string;
  recipientCustomerSerial: string;
  recipientCustomerName: string;
  matrixLevel?: number; // 1..20 for matrix commissions
  passedUpFromLevel?: number;
  passedUpFromCustomerId?: string;
  passedUpReason?: string;
  grossAmount: number;
  govDeductionPercent: number; // 0 for rapid_money, 11.11 for matrix
  govDeductionAmount: number;
  netPayableAmount: number;
  isGovDeductionExempt: boolean;
  settlementStatus: 'pending' | 'partially_settled' | 'settled';
  walletStage?: 'pending' | 'approved' | 'released' | 'settled';
  approvedAt?: string;
  approvedBy?: string;
  releasedAt?: string;
  releaseBatchId?: string;
  commissionSourceTag?: 'rapid_money' | 'matrix' | 'binary_matching' | 'gpg_bonus' | 'manual_adjustment';
  settledAmount: number;
  createdAt: string;
  createdBy: string;
  // Versioned rule & tree attribution lineage
  ruleVersion?: number;
  effectiveDateApplied?: string;
  treeId?: string;
  branchPath?: string;
  sponsorCustomerId?: string | null;
  calculationMethod?: CommissionCalculationMethod;
  calculationBaseAmount?: number;
  percentageApplied?: number;
}

export type AccountingSettlementTarget = 'member_payable' | 'gov_deduction_tax' | 'gov_gst_remittance';

export interface AccountingSettlementRecord {
  id: string;
  voucherNumber: string; // e.g. SET-2026-0001
  idempotencyKey: string;
  targetType: AccountingSettlementTarget;
  customerId?: string;
  customerSerial?: string;
  recipientName: string;
  amount: number;
  paymentMethod: 'bank_transfer' | 'cash' | 'fonepay_qr' | 'cheque' | 'tax_challan';
  referenceNumber: string;
  notes?: string;
  commissionIds?: string[];
  settledAt: string;
  settledBy: string;
}

export interface LimitBalanceSnapshot {
  approved: number;
  used: number;
  reserved: number;
  remaining: number;
  approvedQty?: number;
  usedQty?: number;
  reservedQty?: number;
}

export interface AccountingAuditLogRecord {
  id: string;
  timestamp: string;
  action:
    | 'SETTINGS_UPDATED'
    | 'PACKAGE_ALLOCATED'
    | 'MATRIX_PLACED'
    | 'MATRIX_MOVED'
    | 'MATRIX_STRUCTURE_UPDATED'
    | 'COMMISSION_RULES_UPDATED'
    | 'RAPID_MONEY_ISSUED'
    | 'MATRIX_COMMISSION_DISTRIBUTED'
    | 'LEVEL_PASSED_UP'
    | 'MEMBER_SETTLEMENT'
    | 'GOV_TAX_SETTLEMENT'
    | 'LIMIT_RESERVED'
    | 'LIMIT_ADJUSTED'
    | 'LIMIT_RELEASED'
    | 'LIMIT_DEDUCTED'
    | 'LIMIT_PARTIAL_DISPATCHED'
    | 'LIMIT_REMAINING_CLOSED';
  actor: string;
  entityId: string;
  details: string;
  amountInvolved?: number;
  orderId?: string;
  customerId?: string;
  referenceId?: string;
  previousLimitBalance?: LimitBalanceSnapshot;
  newLimitBalance?: LimitBalanceSnapshot;
}

export interface MemberPayableSummary {
  customerId: string;
  customerSerial: string;
  customerName: string;
  category: CustomerCategory;
  customerStatus: string;
  rapidMoneyGross: number;
  matrixGross: number;
  totalGross: number;
  govDeductionTotal: number;
  netPayableTotal: number;
  settledTotal: number;
  pendingPayable: number;
  commissionCount: number;
  hasReceivedRapidMoney: boolean;
}

export interface AccountingDashboardMetrics {
  totalPackageCount: number;
  totalPackageSales: number;
  totalGst: number;
  productStockCost: number;
  totalCommissionPool: number;
  rapidMoneyPaid: number;
  remainingCommissionPool: number;
  grossMatrixCommission: number;
  totalGovDeduction: number;
  govTaxPayable: number;
  govGstCollected: number;
  govGstRemitted: number;
  memberNetPayable: number;
  companyProfitAllocation: number;
  operatingExpenses: number;
  actualNetProfit: number;
  pendingPayments: number;
  completedPayments: number;
}

// ============================================================================
// MATRIX TREE BUILDER, MEMBER PLACEMENT & CONFIGURABLE COMMISSION ENGINE
// ============================================================================

export type MatrixStructureType = 'forced_matrix' | 'binary_matrix' | 'ternary_matrix' | 'quad_matrix' | 'unilevel' | 'custom';
export type MatrixPlacementMode = 'manual' | 'automatic_bfs' | 'hybrid';

export interface MatrixTreeConfig {
  id: string; // 'main' for primary tree or 'tree-<id>' for additional Admin-created trees
  treeName: string;
  matrixType: MatrixStructureType;
  positionsPerParent: number; // Configurable N-wide children (e.g. 2, 3, 4, 5...)
  maxDepth: number; // Configurable max depth / number of levels
  placementMode: MatrixPlacementMode;
  allowAutoSpillover: boolean;
  sponsorMustBeActive: boolean;
  sponsorCanDifferFromParent: boolean;
  branchLabelStyle: 'numeric' | 'alphabetical'; // 'Branch 1' vs 'Branch A'
  eligibleCategories: CustomerCategory[];
  requireActiveApprovedMember: boolean;
  headCustomerId: string | null;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface MatrixPlacementHistoryRecord {
  id: string;
  treeId: string;
  customerId: string;
  customerSerial: string;
  customerName: string;
  action: 'INITIAL_PLACEMENT' | 'SET_TREE_HEAD' | 'MOVED_PLACEMENT' | 'SPONSOR_UPDATED';
  previousParentCustomerId: string | null;
  newParentCustomerId: string | null;
  previousSponsorCustomerId: string | null;
  newSponsorCustomerId: string | null;
  previousPositionIndex: number | null;
  newPositionIndex: number | null;
  previousLevel: number | null;
  newLevel: number | null;
  previousBranchPath: string | null;
  newBranchPath: string | null;
  reason: string;
  performedBy: string;
  authorizedBy?: string;
  timestamp: string;
}

export type CommissionCalculationMethod = 'percentage' | 'fixed_amount';
export type CommissionCalculationBase = 'package_price_before_gst' | 'commission_pool' | 'gross_sale' | 'custom_base';
export type CommissionRuleCategory =
  | 'level'
  | 'gpg'
  | 'rapid_money'
  | 'package'
  | 'rank'
  | 'eligibility'
  | 'expense_deduction'
  | 'pool_allocation'
  | 'collapse'
  | 'branch';

export interface CommissionRuleItem {
  id: string;
  code: string;
  name: string;
  category: CommissionRuleCategory;
  level?: number;
  packageCategory?: CustomerCategory;
  rankName?: string;
  branchTarget?: string;
  calculationMethod: CommissionCalculationMethod;
  allowCombinedMode?: boolean;
  percentage: number;
  fixedAmount: number;
  calculationBase: CommissionCalculationBase;
  customBaseAmount?: number;
  effectiveDate: string; // YYYY-MM-DD
  isEnabled: boolean;
  notes?: string;
}

export interface CommissionRuleConfig {
  id: 'active';
  version: number;
  effectiveDate: string;
  packageBaseAmount: number; // Default 101000
  commissionPoolAmount: number; // Default 60000
  gpgMethod: CommissionCalculationMethod;
  gpgPercentage: number;
  gpgFixedAmount: number;
  rapidMoneyAmount: number; // Default 20860
  govDeductionPercent: number; // Default 11.11
  expenseDeductionPercent: number; // Configurable expense deduction %
  collapseMissingLevels: boolean;
  collapseToUpperEligible: boolean;
  branchBonusEnabled: boolean;
  branchDistributionMode: 'upline_chain' | 'branch_equal_split' | 'head_override';
  poolOverflowAuthorized?: boolean;
  rules: CommissionRuleItem[];
  updatedAt: string;
  updatedBy: string;
  changeReason?: string;
}

export interface CommissionRulePreviewLine {
  ruleId: string;
  code: string;
  name: string;
  category: CommissionRuleCategory;
  calculationMethod: CommissionCalculationMethod;
  allowCombinedMode?: boolean;
  calculationBase: CommissionCalculationBase;
  baseAmount: number;
  percentage: number;
  fixedAmount: number;
  expectedAmount: number;
  isEnabled: boolean;
  countsAgainstPool: boolean;
  isPayableInLedger?: boolean;
  unavailableReason?: string;
}

export interface CommissionConfigPreviewResult {
  packageBaseAmount: number;
  commissionPoolAmount: number;
  lines: CommissionRulePreviewLine[];
  totalAllocatedAmount: number;
  remainingCommissionPool: number;
  differenceOrUnallocatedAmount: number;
  exceedsPool: boolean;
  warnings: string[];
  govDeductionEstimate?: number;
  netPayableEstimate?: number;
}

export interface CommissionConfigHistoryRecord {
  id: string;
  version: number;
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  previousMethod: CommissionCalculationMethod;
  newMethod: CommissionCalculationMethod;
  previousPercentage: number;
  newPercentage: number;
  previousAmount: number;
  newAmount: number;
  changedBy: string;
  changedAt: string;
  effectiveDate: string;
  reason: string;
  snapshotConfig: CommissionRuleConfig;
}

export interface PresentationVisibilitySettings {
  showMemberSerials: boolean;
  showDisplayNames: boolean;
  showSponsorAndParent: boolean;
  showEligibilityStatus: boolean;
  showPackageCategory: boolean; // Admin-controlled (hidden from guests unless enabled)
  showCommissionBreakdown: boolean;
}

// ============================================================================
// UNIFIED BUSINESS RULES, BINARY L/R, C RANK, WALLETS, GPG, TOKENS, ENTITLEMENTS
// ============================================================================

export type MemberLifecycleStatus =
  | 'active'
  | 'inactive'
  | 'deactivated'
  | 'suspended'
  | 'reactivation_pending'
  | 'reactivation_approved'
  | 'rejected';

export interface EntitlementProductQuotaRule {
  productId: string;
  productName: string;
  sku: string;
  variantKey?: string; // Optional size/variant restriction (default 'ALL')
  isActive?: boolean; // Allows Admin to activate/deactivate a limit without deleting it
  maxQuantity: number;
  lockedUnitPrice: number;
}

export interface PackageRuleDefinition {
  packageCode: CustomerCategory; // 'C' | 'B' | 'F'
  displayName: string;
  priceBeforeGst: number;
  gstPercent: number;
  stockCostAllocation: number;
  commissionPoolAllocation: number;
  companyProfitAllocation: number;
  unallocatedReserveAllocation?: number; // Locked unallocated hold (never auto-distributed)
  directUplineAmount?: number; // Paid strictly to Sponsor (not Matrix Parent)
  binaryBvCredit: number; // Legacy read-only historical BV
  commissionEligible: boolean; // e.g., configured by Admin (e.g. C/B eligible, F locked until Premium)
  rapidMoneyEligible: boolean;
  allowUpgradeToC: boolean;
  upgradeToCRequiresDelta: boolean;
  entitlementMaxOrderValueNpr: number;
  entitlementMaxQuantity?: number;
  entitlementValidityDays?: number;
  assignedPricingCategory?: 'cat1' | 'cat2' | 'cat3';
  isPackageActive?: boolean;
  entitlementPriceLockEnabled: boolean;
  entitlementProductQuotas: EntitlementProductQuotaRule[];
}

export interface CRankRuleConfig {
  enabled: boolean;
  permanentNoDemotion: boolean;
  option1DirectCCount: number; // Default 4 direct Category C referrals
  option2DirectCCount: number; // Default 3 direct Category C referrals
  option2DirectFBCount: number; // Default 1 direct F/B referral
  countUpgradedFbWhenC: boolean; // Once upgraded to C, F/B referral counts cleanly
}

export interface BinaryMatchingRuleConfig {
  enabled: boolean;
  pairRatioLeft: number; // Default 1
  pairRatioRight: number; // Default 1
  bonusPerPairInr: number; // Configurable by Admin
  bvPerUnitInr: number; // Configurable BV denominator
  carryForwardUnmatched: boolean; // Unmatched stronger leg carries forward
  flushOnCap: boolean; // Flush or keep carry-forward beyond daily/monthly cap
  dailyCapInr: number;
  monthlyCapInr: number;
  govDeductionPercent: number; // Applied consistently to taxable binary payout
  requireBothLegsActive: boolean;
}

export interface GpgRuleConfig {
  enabled: boolean;
  monthlyQualificationTargetInr: number; // Legacy fallback
  teamGpgTargetInr?: number; // Authoritative ₹4,500/month
  personalGpgTargetInr?: number; // Authoritative ₹2,500/month
  bonusPercentOfCommissionPool: number;
  fixedMonthlyBonusInr: number;
  calculationMethod: CommissionCalculationMethod;
  switchAppliesNextMonthOnly: boolean;
  preventRetroactiveClawback: boolean;
  rule5221Status?: 'pending_confirmation' | 'confirmed';
  dubaiIncomeStatus?: 'pending_confirmation' | 'confirmed';
  dubaiIncomeRatePercent?: number;
}

export interface TokenRuleConfig {
  enabled: boolean;
  nonExpiring: boolean;
  withdrawalOnly: boolean;
  cashCounterRedemptionOnly: boolean;
  inrPerToken: number;
  autoIssuePercentOfReleasedNet: number;
}

export interface CommissionReleaseScheduleConfig {
  requireAdminApprovalBeforeRelease: boolean;
  releaseFrequency: 'monthly' | 'manual_batch';
  monthlyReleaseDay: number; // 1..28
  autoReleaseOnSchedule: boolean;
}

export interface BusinessRuleConfig {
  id: 'active';
  version: number;
  effectiveDate: string; // YYYY-MM-DD
  packages: Record<CustomerCategory, PackageRuleDefinition>;
  cRank: CRankRuleConfig;
  binary: BinaryMatchingRuleConfig;
  gpg: GpgRuleConfig;
  token: TokenRuleConfig;
  release: CommissionReleaseScheduleConfig;
  updatedAt: string;
  updatedBy: string;
  changeNotes?: string;
}

export interface BusinessRuleHistoryRecord {
  id: string;
  version: number;
  effectiveDate: string;
  changedBy: string;
  changedAt: string;
  changeNotes: string;
  snapshot: BusinessRuleConfig;
}

export interface BinaryTreeNode {
  id: string; // customerId
  customerId: string;
  customerSerial: string;
  customerName: string;
  category: CustomerCategory;
  parentNodeId: string | null; // binary upline parent customerId
  parentSerial?: string;
  sponsorCustomerId: string | null;
  sponsorSerial?: string;
  side: 'ROOT' | 'L' | 'R';
  leftChildId: string | null;
  rightChildId: string | null;
  depth: number;
  leftLegCount: number;
  rightLegCount: number;
  leftCarryBv: number;
  rightCarryBv: number;
  totalLeftBv: number;
  totalRightBv: number;
  totalMatchedBv: number;
  dailyMatchedInr: number;
  dailyMatchedDate: string;
  monthlyMatchedInr: number;
  monthlyMatchedMonth: string;
  isActive: boolean;
  placedAt: string;
  updatedAt: string;
}

export interface BinaryMatchLogRecord {
  id: string;
  triggerCustomerId: string;
  triggerSerial: string;
  packageAllocationId: string;
  beneficiaryCustomerId: string;
  beneficiarySerial: string;
  beneficiaryName: string;
  matchedBv: number;
  pairsMatched: number;
  grossBonus: number;
  govDeductionPercent: number;
  govDeductionAmount: number;
  netBonus: number;
  capApplied: boolean;
  cappedReason?: string;
  leftCarryBefore: number;
  rightCarryBefore: number;
  leftCarryAfter: number;
  rightCarryAfter: number;
  commissionRecordId?: string;
  ruleVersion: number;
  createdAt: string;
}

export interface CommissionAdjustmentRecord {
  id: string;
  customerId: string;
  customerSerial: string;
  customerName: string;
  adjustmentType: 'credit' | 'debit';
  amount: number;
  walletStageTarget: 'pending' | 'approved' | 'released';
  reason: string;
  commissionRecordId?: string;
  createdBy: string;
  createdAt: string;
}

export interface GpgMonthlyStateRecord {
  id: string; // `${customerId}::${monthKey}`
  customerId: string;
  customerSerial: string;
  customerName: string;
  monthKey: string; // YYYY-MM
  activeMode: 'personal' | 'team';
  pendingNextMonthMode?: 'personal' | 'team';
  switchRequestedAt?: string;
  qualifiedVolumeInr: number;
  isQualified: boolean;
  bonusEarnedInr: number;
  ruleVersion: number;
  updatedAt: string;
}

export interface TokenWalletRecord {
  id: string; // customerId
  customerId: string;
  customerSerial: string;
  customerName: string;
  totalIssuedTokens: number;
  totalRedeemedTokens: number;
  availableTokens: number; // Always totalIssuedTokens - totalRedeemedTokens, non-expiring
  updatedAt: string;
}

export interface TokenVoucherRecord {
  id: string;
  voucherCode: string; // e.g. TKN-2026-0001
  customerId: string;
  customerSerial: string;
  customerName: string;
  tokensRequested: number;
  inrPerToken: number;
  inrEquivalent: number;
  status: 'pending_counter' | 'redeemed' | 'cancelled';
  createdAt: string;
  redeemedAt?: string;
  redeemedByStaff?: string;
  counterReference?: string;
}

export interface EntitlementSkuQuotaState {
  productId: string;
  productName: string;
  sku: string;
  variantKey?: string;
  isActive?: boolean;
  allowedQty: number;
  reservedQty: number;
  usedQty: number;
  lockedUnitPrice: number;
}

export interface EntitlementLedgerRecord {
  id: string; // `${customerId}::${packageType}`
  customerId: string;
  customerSerial: string;
  customerName: string;
  packageType: CustomerCategory;
  ruleVersionLocked: number;
  effectiveDateLocked: string;
  priceLockEnabled: boolean;
  totalValueLimitNpr: number;
  reservedValueNpr: number;
  usedValueNpr: number;
  maxTotalQuantity?: number; // Optional total quantity cap
  reservedQuantity?: number; // Reserved pcs from Pending/Approved orders
  usedQuantity?: number; // Permanently used pcs deducted on Dispatch
  validFrom?: string;
  validUntil?: string;
  renewalPeriod?: 'none' | 'monthly' | 'quarterly' | 'annual';
  categoryLimits?: Record<string, { maxAmount?: number; maxQuantity?: number; reservedAmount?: number; reservedQuantity?: number; usedAmount?: number; usedQuantity?: number }>;
  skuQuotas: EntitlementSkuQuotaState[];
  createdAt: string;
  updatedAt: string;
}

export interface TradeInquiryRecord {
  id: string;
  inquiryNumber: string; // INQ-2026-0001
  businessName: string;
  contactName: string;
  phone: string;
  email: string;
  city: string;
  message: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt: string;
}

export interface SystemCounterRecord {
  key: string;
  lastNumber: number;
  updatedAt: string;
}




