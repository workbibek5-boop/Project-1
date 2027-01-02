/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Authoritative Server Backend Store Types & Shared Package Limit Calculation
 */

import { roundMoney } from './crypto.ts';

export type ServerRole = 'customer' | 'admin' | 'employee';
export type AdminRoleCode =
  | 'super_admin'
  | 'accounts_admin'
  | 'order_admin'
  | 'matrix_commission_admin'
  | 'inventory_admin'
  | 'support_admin';
export type PackageCategory = 'C' | 'B' | 'F';
export type PricingCategory = 'cat1' | 'cat2' | 'cat3';
export type ServerAccountStatus =
  | 'pending_activation'
  | 'active_pending_password_change'
  | 'active'
  | 'inactive'
  | 'suspended'
  | 'rejected'
  | 'archived';
export type ServerApprovalStatus = 'pending' | 'approved' | 'rejected';
export type ServerOrderStatus =
  | 'Pending'
  | 'Approved'
  | 'Partially Dispatched'
  | 'Dispatched'
  | 'Closed'
  | 'Rejected'
  | 'Cancelled';
export type LimitEventType =
  | 'LIMIT_CONFIGURED'
  | 'LIMIT_RESERVED'
  | 'LIMIT_ADJUSTED'
  | 'LIMIT_RELEASED'
  | 'LIMIT_DEDUCTED'
  | 'LIMIT_PARTIAL_DISPATCHED'
  | 'LIMIT_REMAINING_CLOSED';

export interface ServerAccount {
  id: string;
  userNumber: string;
  role: ServerRole;
  adminRoleCode?: AdminRoleCode | null;
  permissions?: string[];
  fullName: string;
  businessName?: string | null;
  phone: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  alternatePhone?: string | null;
  nomineeName?: string | null;
  profileCompletedAt?: string | null;
  packageCategory: PackageCategory;
  pricingCategory: PricingCategory;
  treeLineHeadCode?: string | null;
  treeLineAlphabet?: string | null;
  paymentVerified: boolean;
  paymentVerifiedAt?: string | null;
  paymentVerifiedBy?: string | null;
  paymentReference?: string | null;
  passwordHash?: string | null;
  legacyMigrationRequired: boolean;
  activationCodeHash?: string | null;
  activationExpiresAt?: string | null;
  status: ServerAccountStatus;
  approvalStatus: ServerApprovalStatus;
  isArchived: boolean;
  employeeId?: string | null;
  username?: string | null;
  department?: string | null;
  employeeRole?: string | null;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: string | null;
  tempPasswordUsedAt?: string | null;
  createdBy?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeAccountProfile {
  id: string;
  userNumber: string;
  role: ServerRole;
  adminRoleCode?: AdminRoleCode | null;
  permissions?: string[];
  fullName: string;
  businessName?: string | null;
  phone: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  alternatePhone?: string | null;
  nomineeName?: string | null;
  profileCompletedAt?: string | null;
  profileCompleted?: boolean;
  packageCategory: PackageCategory;
  pricingCategory: PricingCategory;
  treeLineHeadCode?: string | null;
  treeLineAlphabet?: string | null;
  paymentVerified: boolean;
  paymentVerifiedAt?: string | null;
  status: ServerAccountStatus;
  approvalStatus: ServerApprovalStatus;
  legacyMigrationRequired: boolean;
  employeeId?: string | null;
  username?: string | null;
  department?: string | null;
  employeeRole?: string | null;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: string | null;
  createdBy?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServerSession {
  id: string;
  tokenHash: string;
  accountId: string;
  role: ServerRole;
  csrfTokenHash: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: string;
  revokedAt?: string | null;
  lastSeenAt: string;
  createdAt: string;
}

export interface ServerEntitlement {
  id: string;
  accountId: string;
  packageCategory: PackageCategory;
  currencyCode: string;
  approvedLimitAmount: number;
  usedAmount: number;
  reservedAmount: number;
  maxTotalQuantity?: number | null;
  usedQuantity: number;
  reservedQuantity: number;
  validFrom?: string | null;
  validUntil?: string | null;
  renewalPeriod: 'monthly' | 'quarterly' | 'annual' | 'none';
  version: number;
  updatedAt: string;
}

export interface ServerLimitSummary {
  entitlementId: string;
  accountId: string;
  packageCategory: PackageCategory;
  currencyCode: string;
  approvedLimit: number;
  usedAmount: number;
  reservedAmount: number;
  remainingAmount: number;
  maxTotalQuantity: number | null;
  usedQuantity: number;
  reservedQuantity: number;
  remainingQuantity: number | null;
  validFrom: string | null;
  validUntil: string | null;
  renewalPeriod: string;
  isExpired: boolean;
  isNotYetValid: boolean;
  version: number;
}

export interface ServerOrderItem {
  id: string;
  orderId: string;
  productId: string;
  variantId?: string | null;
  sku: string;
  productName: string;
  size: string;
  color: string;
  requestedQty: number;
  approvedQty: number;
  dispatchedQty: number;
  unitPriceAmount: number;
  gstRatePercent: number;
  lineSubtotalAmount: number;
  lineGstAmount: number;
  lineTotalAmount: number;
}

export interface ServerOrder {
  id: string;
  orderNumber: string;
  idempotencyKey?: string | null;
  accountId: string;
  packageCategory: PackageCategory;
  pricingCategory: PricingCategory;
  status: ServerOrderStatus;
  currencyCode: string;
  subtotalAmount: number;
  gstAmount: number;
  grandTotalAmount: number;
  reservedAmount: number;
  reservedQuantity: number;
  dispatchedAmount: number;
  dispatchedQuantity: number;
  shippingAddress: string;
  contactPhone: string;
  customerNotes?: string | null;
  rejectionReason?: string | null;
  closedReason?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  dispatchedAt?: string | null;
  closedAt?: string | null;
  items: ServerOrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ServerLimitEvent {
  id: string;
  entitlementId: string;
  orderId?: string | null;
  accountId: string;
  eventType: LimitEventType;
  amountInvolved: number;
  qtyInvolved: number;
  prevApprovedAmount: number;
  prevUsedAmount: number;
  prevReservedAmount: number;
  newApprovedAmount: number;
  newUsedAmount: number;
  newReservedAmount: number;
  actorId: string;
  actorRole: 'customer' | 'admin' | 'system';
  referenceId: string;
  reason: string;
  createdAt: string;
}

export interface StoreActionResult<T = void> {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  data?: T;
  idempotentReplay?: boolean;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  attemptCount: number;
}

export interface OrderCreateInput {
  accountId: string;
  idempotencyKey?: string;
  shippingAddress: string;
  contactPhone: string;
  customerNotes?: string;
  items: Array<{
    productId: string;
    variantId?: string;
    quantity: number;
  }>;
}

export interface DispatchOrderInput {
  orderId: string;
  actorId: string;
  environment?: 'production' | 'sandbox';
  skipBvPost?: boolean;
  partialItems?: Array<{
    productId: string;
    variantId?: string;
    dispatchQuantity: number;
  }>;
}

export function sanitizeAccount(account: ServerAccount): SafeAccountProfile {
  return {
    id: account.id,
    userNumber: account.userNumber,
    role: account.role,
    adminRoleCode: account.adminRoleCode ?? null,
    permissions: Array.isArray(account.permissions) ? account.permissions : [],
    fullName: account.fullName,
    businessName: account.businessName ?? null,
    phone: account.phone,
    email: account.email ?? null,
    address: account.address ?? null,
    city: account.city ?? null,
    state: account.state ?? null,
    postalCode: account.postalCode ?? null,
    alternatePhone: account.alternatePhone ?? null,
    nomineeName: account.nomineeName ?? null,
    profileCompletedAt: account.profileCompletedAt ?? null,
    profileCompleted: Boolean(account.profileCompletedAt),
    packageCategory: account.packageCategory,
    pricingCategory: account.pricingCategory,
    treeLineHeadCode: account.treeLineHeadCode ?? null,
    treeLineAlphabet: account.treeLineAlphabet ?? null,
    paymentVerified: account.paymentVerified,
    paymentVerifiedAt: account.paymentVerifiedAt ?? null,
    status: account.status,
    approvalStatus: account.approvalStatus,
    legacyMigrationRequired: account.legacyMigrationRequired,
    employeeId: account.employeeId ?? null,
    username: account.username ?? null,
    department: account.department ?? null,
    employeeRole: account.employeeRole ?? null,
    mustChangePassword: Boolean(account.mustChangePassword),
    tempPasswordExpiresAt: account.tempPasswordExpiresAt ?? null,
    createdBy: account.createdBy ?? null,
    lastLoginAt: account.lastLoginAt ?? null,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

export function computeServerLimitSummary(
  ent: ServerEntitlement,
  referenceDate: Date = new Date()
): ServerLimitSummary {
  const approvedLimit = roundMoney(Math.max(0, ent.approvedLimitAmount));
  const usedAmount = roundMoney(Math.max(0, ent.usedAmount));
  const reservedAmount = roundMoney(Math.max(0, ent.reservedAmount));
  const remainingAmount =
    approvedLimit > 0 ? roundMoney(Math.max(0, approvedLimit - usedAmount - reservedAmount)) : 0;

  const maxTotalQuantity =
    ent.maxTotalQuantity !== null && ent.maxTotalQuantity !== undefined && ent.maxTotalQuantity > 0
      ? Math.floor(ent.maxTotalQuantity)
      : null;
  const usedQuantity = Math.max(0, Math.floor(ent.usedQuantity));
  const reservedQuantity = Math.max(0, Math.floor(ent.reservedQuantity));
  const remainingQuantity =
    maxTotalQuantity !== null
      ? Math.max(0, maxTotalQuantity - usedQuantity - reservedQuantity)
      : null;

  const nowMs = referenceDate.getTime();
  const isNotYetValid = Boolean(ent.validFrom && nowMs < Date.parse(ent.validFrom));
  const isExpired = Boolean(ent.validUntil && nowMs > Date.parse(ent.validUntil));

  return {
    entitlementId: ent.id,
    accountId: ent.accountId,
    packageCategory: ent.packageCategory,
    currencyCode: ent.currencyCode,
    approvedLimit,
    usedAmount,
    reservedAmount,
    remainingAmount,
    maxTotalQuantity,
    usedQuantity,
    reservedQuantity,
    remainingQuantity,
    validFrom: ent.validFrom ?? null,
    validUntil: ent.validUntil ?? null,
    renewalPeriod: ent.renewalPeriod,
    isExpired,
    isNotYetValid,
    version: ent.version,
  };
}

export interface AuthoritativeBackendStore {
  readonly backendKind: 'postgres' | 'test_memory';

  // Accounts & onboarding
  findAccountByUserNumber(userNumber: string): Promise<ServerAccount | null>;
  findAccountByIdentifier(identifier: string): Promise<ServerAccount | null>;
  findAccountById(accountId: string): Promise<ServerAccount | null>;
  recordLoginSuccess(accountId: string): Promise<void>;
  ensureBootstrapAdmin(params: {
    userNumber: string;
    passwordHash: string;
    fullName?: string;
    phone?: string;
    email?: string;
  }): Promise<StoreActionResult<{ account: ServerAccount; action: 'created' | 'unchanged' }>>;
  countAdminAccounts?(): Promise<number>;
  claimInitialOwnerAdmin?(params: {
    userNumber: string;
    passwordHash: string;
    fullName?: string;
    phone?: string;
    email?: string;
    ipAddress?: string;
  }): Promise<StoreActionResult<{ account: ServerAccount }>>;
  rotateAdminCredential?(params: {
    targetUserNumber: string;
    passwordHash: string;
    actorId: string;
    reason: string;
    archiveSupersededAdmins?: boolean;
    fullName?: string;
    phone?: string;
    email?: string;
  }): Promise<
    StoreActionResult<{
      account: ServerAccount;
      action: 'created' | 'rotated';
      revokedSessionCount: number;
      archivedAdminIds: string[];
    }>
  >;
  createCustomerAccount(params: {
    userNumber: string;
    fullName: string;
    businessName?: string;
    phone: string;
    email?: string;
    packageCategory: PackageCategory;
    pricingCategory: PricingCategory;
    treeLineHeadCode?: string;
    treeLineAlphabet?: string;
    activationCodeHash?: string | null;
    activationExpiresAt?: string | null;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  completePasswordSetup(params: {
    userNumber: string;
    fullName: string;
    phone: string;
    activationCode?: string;
    newPasswordHash: string;
    verifyActivationCodeFn: (code: string, hash: string | null | undefined) => Promise<boolean>;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  completeForcedPasswordChange(params: {
    accountId: string;
    newPasswordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  adminResetCustomerPassword(params: {
    accountId: string;
    activationCodeHash: string;
    activationExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<{ accountId: string; expiresAt: string }>>;
  verifyCustomerPayment(params: {
    accountId: string;
    verified: boolean;
    paymentReference?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  issueCustomerCredentials(params: {
    accountId?: string;
    userNumber?: string;
    fullName?: string;
    businessName?: string;
    phone?: string;
    email?: string;
    packageCategory?: PackageCategory;
    pricingCategory?: PricingCategory;
    treeLineHeadCode?: string;
    treeLineAlphabet?: string;
    paymentReference?: string;
    tempPasswordHash: string;
    tempPasswordExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  resetCustomerTempPassword(params: {
    accountId: string;
    tempPasswordHash: string;
    tempPasswordExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  listCustomers(filter: { search?: string; status?: string }): Promise<SafeAccountProfile[]>;
  completeMemberProfile(params: {
    accountId: string;
    fullName: string;
    phone: string;
    email?: string;
    businessName?: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    alternatePhone?: string;
    nomineeName?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  setCustomerAccountStatus(params: {
    accountId: string;
    status: 'active' | 'suspended' | 'inactive';
    reason?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;

  // Employee accounts (Admin-created, temporary password auth)
  listEmployees(filter: { search?: string }): Promise<SafeAccountProfile[]>;
  createEmployeeAccount(params: {
    fullName: string;
    phone: string;
    employeeRole: string;
    department?: string;
    employeeId?: string;
    username?: string;
    passwordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  setEmployeeAccountStatus(params: {
    accountId: string;
    active: boolean;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  resetEmployeePassword(params: {
    accountId: string;
    tempPasswordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;
  forceEmployeePasswordChange(params: {
    accountId: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>>;

  // Admin Account & Security Settings (preserves immutable account.id)
  getAdminAccountSecurityOverview(accountId: string): Promise<{
    account: SafeAccountProfile;
    passwordUpdatedAt: string | null;
    history: Array<{
      id: string;
      action: string;
      actorId: string;
      actorRole: string;
      createdAt: string;
      summary: string;
      previousUserNumber?: string | null;
      newUserNumber?: string | null;
    }>;
  } | null>;
  checkAdminUserNumberAvailability(
    candidateUserNumber: string,
    excludeAccountId: string
  ): Promise<{ normalized: string; available: boolean; isCurrent: boolean }>;
  updateAdminUserNumberInPlace(params: {
    accountId: string;
    newUserNumber: string;
    actorId: string;
  }): Promise<StoreActionResult<{ account: ServerAccount; previousUserNumber: string; revokedSessionCount: number }>>;
  issueAdminRecoveryChallenge(params: {
    targetUserNumber: string;
    challengeHash: string;
    expiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<{ accountId: string; userNumber: string; expiresAt: string }>>;
  verifyAdminRecoveryChallenge(params: {
    userNumber: string;
    recoveryCode: string;
    verifyChallengeFn: (code: string, storedHash: string | null | undefined) => Promise<boolean>;
  }): Promise<StoreActionResult<{ accountId: string; userNumber: string; adminRoleCode: string; expiresAt: string }>>;
  completeOwnerAuthorizedAdminReset(params: {
    currentUserNumber: string;
    recoveryCode: string;
    newUserNumber: string;
    newPasswordHash: string;
    verifyChallengeFn: (code: string, storedHash: string | null | undefined) => Promise<boolean>;
  }): Promise<
    StoreActionResult<{
      accountId: string;
      previousUserNumber: string;
      newUserNumber: string;
      adminRoleCode: string;
      revokedSessionCount: number;
    }>
  >;

  // Sessions & rate limits
  createSession(params: {
    accountId: string;
    role: ServerRole;
    tokenHash: string;
    csrfTokenHash: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: string;
  }): Promise<ServerSession>;
  findActiveSessionByTokenHash(tokenHash: string): Promise<{ session: ServerSession; account: ServerAccount } | null>;
  revokeSessionByTokenHash(tokenHash: string): Promise<void>;
  revokeAllSessionsForAccount(accountId: string): Promise<void>;
  checkRateLimit(bucketKey: string, maxAttempts: number, windowMs: number, lockMs: number): Promise<RateLimitCheckResult>;
  recordRateLimitFailure(bucketKey: string, maxAttempts: number, windowMs: number, lockMs: number): Promise<RateLimitCheckResult>;
  clearRateLimit(bucketKey: string): Promise<void>;

  // Limits & audit
  getEntitlementForAccount(accountId: string): Promise<ServerEntitlement | null>;
  configureCustomerLimit(params: {
    accountId: string;
    approvedLimitAmount: number;
    maxTotalQuantity?: number | null;
    validFrom?: string | null;
    validUntil?: string | null;
    renewalPeriod?: 'monthly' | 'quarterly' | 'annual' | 'none';
    actorId: string;
    reason: string;
  }): Promise<StoreActionResult<ServerLimitSummary>>;
  listLimitEvents(filter: { accountId?: string; orderId?: string }): Promise<ServerLimitEvent[]>;

  // Orders (transactional, locked, idempotent, server-priced)
  createOrderAndReserveLimit(input: OrderCreateInput): Promise<StoreActionResult<ServerOrder>>;
  listOrders(filter: { accountId?: string }): Promise<ServerOrder[]>;
  getOrderById(orderId: string): Promise<ServerOrder | null>;
  cancelOrderAndReleaseLimit(params: {
    orderId: string;
    actorId: string;
    actorRole: ServerRole;
    reason: string;
  }): Promise<StoreActionResult<ServerOrder>>;
  approveOrder(params: {
    orderId: string;
    actorId: string;
    items?: Array<{ itemId: string; approvedQty: number }>;
  }): Promise<StoreActionResult<ServerOrder>>;
  rejectOrCloseOrder(params: {
    orderId: string;
    actorId: string;
    reason: string;
  }): Promise<StoreActionResult<ServerOrder>>;
  dispatchOrder(input: DispatchOrderInput): Promise<StoreActionResult<ServerOrder>>;

  // Integrated Matrix, Batch Onboarding, Verified Purchase, GPG, Premium & Append-Only Ledger
  listMatrixTrees(environment: DataEnvironment): Promise<ServerMatrixTree[]>;
  ensureMatrixTree(params: {
    id: string;
    treeName: string;
    matrixType?: string;
    positionsPerParent?: number;
    maxDepth?: number;
    eligibleCategories?: PackageCategory[];
    environment: DataEnvironment;
    actorId: string;
  }): Promise<StoreActionResult<ServerMatrixTree>>;
  getMatrixIntegrityReport(treeId: string, environment: DataEnvironment): Promise<StoreActionResult<ServerMatrixIntegrityReport>>;
  getMatrixLevelRuleConfig(params: {
    environment: DataEnvironment;
    treeId: string;
    packageCode: PackageCategory;
  }): Promise<ServerMatrixLevelRuleConfig | null>;
  saveMatrixLevelRuleConfig(params: {
    environment: DataEnvironment;
    treeId: string;
    packageCode: PackageCategory;
    levelRatesBps: number[];
    tdsRateBps: number;
    approvalStatus: 'confirmed' | 'pending_confirmation';
    actorId: string;
  }): Promise<StoreActionResult<ServerMatrixLevelRuleConfig>>;
  registerMemberWithPlacement(input: IntegratedMemberRegisterInput): Promise<StoreActionResult<IntegratedMemberRegisterResult>>;
  processMemberBatch(input: BatchMemberInput): Promise<StoreActionResult<BatchMemberResult>>;
  listBatchJobs(environment: DataEnvironment): Promise<ServerBatchJob[]>;
  postVerifiedPaidPurchase(input: VerifiedPurchasePostInput): Promise<StoreActionResult<VerifiedPurchasePostResult>>;
  listPurchaseAllocations(filter: {
    environment: DataEnvironment;
    accountId?: string;
  }): Promise<ServerPurchaseAllocation[]>;
  refundPurchaseAllocation(params: {
    allocationId: string;
    environment: DataEnvironment;
    reason: string;
    actorId: string;
  }): Promise<StoreActionResult<RefundAllocationResult>>;
  evaluateGpgForMonth(params: {
    monthKey: string;
    environment: DataEnvironment;
  }): Promise<StoreActionResult<GpgEvaluationSummaryRow[]>>;
  evaluatePremiumForEnvironment(environment: DataEnvironment): Promise<StoreActionResult<PremiumEvaluationSummaryRow[]>>;
  getMemberIncomeProfile(params: {
    accountId: string;
    monthKey: string;
    treeId?: string;
    environment: DataEnvironment;
  }): Promise<StoreActionResult<ServerMemberIncomeProfile>>;
  listHistoricalBackups(environment: DataEnvironment): Promise<ServerBackupSnapshot[]>;
  createHistoricalBackup(params: {
    environment: DataEnvironment;
    reason: string;
    actorId: string;
  }): Promise<StoreActionResult<ServerBackupSnapshot>>;
}

export type DataEnvironment = 'production' | 'sandbox';

export interface ServerMatrixTree {
  id: string;
  treeName: string;
  matrixType: string;
  positionsPerParent: number;
  maxDepth: number;
  eligibleCategories: PackageCategory[];
  headAccountId: string | null;
  environment: DataEnvironment;
  isActive: boolean;
  totalNodes: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServerMatrixPlacement {
  id: string;
  treeId: string;
  accountId: string;
  userNumber: string;
  fullName: string;
  packageCategory: PackageCategory;
  parentAccountId: string | null;
  sponsorAccountId: string | null;
  positionIndex: number;
  depth: number;
  branchPath: string;
  isEligible: boolean;
  environment: DataEnvironment;
  placedAt: string;
}

export interface ServerMatrixIntegrityReport {
  treeId: string;
  treeName: string;
  environment: DataEnvironment;
  totalNodes: number;
  rootCount: number;
  maxOccupiedDepth: number;
  healthy: boolean;
  errorCount: number;
  warningCount: number;
  issues: Array<{
    severity: 'error' | 'warning';
    code: string;
    accountId: string;
    message: string;
  }>;
  checkedAt: string;
}

export interface ServerMatrixLevelRuleConfig {
  id: string;
  environment: DataEnvironment;
  treeId: string;
  packageCode: PackageCategory;
  levelRatesBps: number[];
  tdsRateBps: number;
  approvalStatus: 'confirmed' | 'pending_confirmation';
  approvedBy: string | null;
  approvedAt: string | null;
  updatedAt: string;
}

export interface ServerPurchaseAllocation {
  id: string;
  allocationNumber: string;
  idempotencyKey: string;
  environment: DataEnvironment;
  accountId: string;
  userNumber?: string;
  fullName?: string;
  sponsorAccountId: string | null;
  matrixParentAccountId: string | null;
  treeId: string;
  packageCode: PackageCategory;
  basePricePaise: number;
  gstPercentBps: number;
  gstAmountPaise: number;
  grossInvoicePaise: number;
  productAllocationPaise: number;
  rapidMoneyPaise: number;
  directUplinePaise: number;
  matrixPoolPaise: number;
  companyProfitPaise: number;
  unallocatedHoldPaise: number;
  eligibleBvPaise: number;
  paymentVerified: boolean;
  paymentReference: string | null;
  status: 'paid' | 'refunded' | 'cancelled';
  monthKey: string;
  blockedComponents: string[];
  refundedAt: string | null;
  refundedBy: string | null;
  refundReason: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ServerCommissionLedgerEntry {
  id: string;
  idempotencyKey: string;
  environment: DataEnvironment;
  entryType:
    | 'rapid_money'
    | 'direct_upline'
    | 'matrix_level'
    | 'premium_bv'
    | 'absent_reallocation'
    | 'hold_no_eligible_upline'
    | 'unallocated_reserve'
    | 'reversal_adjustment'
    | 'legacy_binary_readonly';
  treeId: string | null;
  sourceAllocationId: string | null;
  sourceAccountId: string | null;
  recipientAccountId: string | null;
  recipientUserNumber?: string | null;
  recipientFullName?: string | null;
  matrixLevel: number | null;
  presenceStatus: 'PRESENT' | 'ABSENT' | null;
  reallocatedFromAccountId: string | null;
  reallocatedFromUserNumber?: string | null;
  reallocationReason: string | null;
  grossPaise: number;
  tdsRateBps: number;
  tdsPaise: number;
  netPaise: number;
  visibilityStatus: 'QUALIFIED' | 'NOT QUALIFIED' | 'PREMIUM' | 'PENDING' | 'PAID' | 'BLOCKED' | 'HOLD';
  blockedReason: string | null;
  monthKey: string;
  ruleVersion: number;
  createdBy: string;
  createdAt: string;
}

export interface IntegratedMemberRegisterInput {
  environment: DataEnvironment;
  userNumber?: string;
  fullName: string;
  businessName?: string;
  phone: string;
  email?: string;
  packageCategory: PackageCategory;
  pricingCategory?: PricingCategory;
  treeId: string;
  sponsorAccountId?: string | null;
  matrixParentAccountId?: string | null;
  positionIndex?: number;
  approvedLimitAmount?: number;
  paymentVerified?: boolean;
  paymentReference?: string;
  purchaseIdempotencyKey?: string;
  eligibleBvPaise?: number;
  monthKey?: string;
  actorId: string;
}

export interface IntegratedMemberRegisterResult {
  account: SafeAccountProfile;
  placement: ServerMatrixPlacement;
  limits: ServerLimitSummary | null;
  purchaseResult?: VerifiedPurchasePostResult | null;
}

export interface BatchMemberRowInput {
  rowNumber: number;
  userNumber?: string;
  fullName: string;
  businessName?: string;
  phone: string;
  email?: string;
  packageCategory: PackageCategory;
  sponsorRef?: string | null; // accountId or userNumber
  matrixParentRef?: string | null; // accountId or userNumber
  positionIndex?: number;
  approvedLimitAmount?: number;
  paymentVerified?: boolean;
  paymentReference?: string;
  eligibleBvPaise?: number;
}

export interface BatchMemberInput {
  batchCode: string;
  environment: DataEnvironment;
  treeId: string;
  dryRun: boolean;
  monthKey?: string;
  actorId: string;
  members: BatchMemberRowInput[];
}

export interface BatchMemberRowOutcome {
  rowNumber: number;
  userNumber: string;
  fullName: string;
  packageCategory: PackageCategory;
  status: 'valid' | 'committed' | 'error';
  accountId?: string;
  matrixParentAccountId?: string | null;
  sponsorAccountId?: string | null;
  depth?: number;
  positionIndex?: number;
  error?: string;
  warnings?: string[];
}

export interface ServerBatchJob {
  id: string;
  batchCode: string;
  environment: DataEnvironment;
  treeId: string | null;
  status: 'validated' | 'committed' | 'partial_failed' | 'failed';
  requestedCount: number;
  validatedCount: number;
  committedCount: number;
  failedCount: number;
  report: {
    rows: BatchMemberRowOutcome[];
    blockedRules: string[];
    totalValid: number;
    totalErrors: number;
  };
  createdBy: string;
  createdAt: string;
  committedAt: string | null;
}

export interface BatchMemberResult {
  job: ServerBatchJob;
  idempotentReplay: boolean;
}

export interface VerifiedPurchasePostInput {
  environment: DataEnvironment;
  accountId: string;
  treeId: string;
  packageCode: PackageCategory;
  idempotencyKey: string;
  paymentVerified: boolean;
  paymentReference?: string;
  eligibleBvPaise?: number;
  monthKey?: string;
  actorId: string;
}

export interface VerifiedPurchasePostResult {
  allocation: ServerPurchaseAllocation;
  ledgerEntries: ServerCommissionLedgerEntry[];
  gpgUpdated: GpgEvaluationSummaryRow | null;
  premiumUpdated: PremiumEvaluationSummaryRow | null;
  blockedComponents: string[];
  idempotentReplay: boolean;
}

export interface RefundAllocationResult {
  allocation: ServerPurchaseAllocation;
  reversalEntries: ServerCommissionLedgerEntry[];
  totalReversalPaise: number;
  gpgRecalculated: GpgEvaluationSummaryRow | null;
  premiumRecalculated: PremiumEvaluationSummaryRow | null;
}

export interface GpgEvaluationSummaryRow {
  accountId: string;
  userNumber: string;
  fullName: string;
  packageCategory: PackageCategory;
  monthKey: string;
  teamTargetPaise: number;
  personalTargetPaise: number;
  teamGpgPaise: number;
  personalGpgPaise: number;
  isQualified: boolean;
  qualifiedBy: 'both' | 'team' | 'personal' | 'none';
  statusLabel: 'QUALIFIED' | 'NOT QUALIFIED';
  dubaiStatus: 'pending_confirmation';
  rule5221Status: 'pending_confirmation';
}

export interface PremiumEvaluationSummaryRow {
  accountId: string;
  userNumber: string;
  fullName: string;
  originalPackageCode: PackageCategory;
  isPremium: boolean;
  verifiedDirectCCount: number;
  qualifyingDirectCIds: string[];
  startingBvRateBps: number;
  qualifiedAt: string | null;
}

export interface ServerMemberIncomeProfile {
  environment: DataEnvironment;
  account: SafeAccountProfile;
  originalPackage: PackageCategory;
  currentStatus: 'F' | 'B' | 'C' | 'PREMIUM';
  isPremium: boolean;
  sponsor: { accountId: string; userNumber: string; fullName: string } | null;
  matrixParent: { accountId: string; userNumber: string; fullName: string } | null;
  treeId: string;
  matrixLevel: number | null;
  positionIndex: number | null;
  branchPath: string | null;
  directReferralCount: number;
  totalTeamCount: number;
  qualifyingDirectCCount: number;
  monthKey: string;
  gpg: GpgEvaluationSummaryRow;
  premium: PremiumEvaluationSummaryRow;
  limits: ServerLimitSummary | null;
  totalsPaise: {
    rapidMoneyPaise: number;
    directUplinePaise: number;
    matrixLevelPaise: number;
    absentReallocationReceivedPaise: number;
    premiumBvPaise: number;
    holdReservePaise: number;
    legacyBinaryPaise: number;
    reversalsPaise: number;
    grossIncomePaise: number;
    tdsPaise: number;
    netIncomePaise: number;
    paidPaise: number;
    pendingPaise: number;
    blockedPaise: number;
    totalIncomePaise: number;
  };
  blockedReasons: string[];
  matrixLevelBreakdown: Array<{
    level: number;
    rateBps: number | null;
    eligibleBvPaise: number;
    grossPaise: number;
    originalRecipient: string;
    actualRecipient: string;
    presenceStatus: 'PRESENT' | 'ABSENT' | 'NONE';
    reallocationReason: string | null;
    visibilityStatus: string;
  }>;
  allocations: ServerPurchaseAllocation[];
  ledgerEntries: ServerCommissionLedgerEntry[];
}

export interface ServerBackupSnapshot {
  id: string;
  environment: DataEnvironment;
  reason: string;
  summary: {
    accountCount: number;
    matrixTreeCount: number;
    placementCount: number;
    allocationCount: number;
    ledgerEntryCount: number;
    legacyBinaryCount: number;
  };
  createdBy: string;
  createdAt: string;
}

