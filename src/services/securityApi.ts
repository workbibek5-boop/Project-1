/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Typed Frontend Client for Authoritative Server-Side Auth & Package Limit APIs
 *
 * Security Rules:
 *  - CSRF token is held ONLY in JS memory (never written to localStorage/sessionStorage).
 *  - Session cookies are HttpOnly and sent automatically via credentials: 'include'.
 *  - Clearly distinguishes backend-unconfigured (503 DATABASE_NOT_CONFIGURED) from
 *    auth failures (401/403) and validation rejections (400).
 */

export interface ApiResponse<T> {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  data?: T;
  unavailable?: boolean;
}

export interface ServerHealthPayload {
  server: string;
  database: {
    status: 'unconfigured' | 'ok' | 'error';
    configured: boolean;
    message: string;
  };
  adminEnvConfigured: boolean;
}

export interface ServerLimitSummaryDto {
  entitlementId: string;
  accountId: string;
  packageCategory: 'C' | 'B' | 'F';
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

export interface ServerSafeAccountDto {
  id: string;
  userNumber: string;
  role: 'customer' | 'admin' | 'employee';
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
  packageCategory: 'C' | 'B' | 'F';
  pricingCategory: 'cat1' | 'cat2' | 'cat3';
  treeLineHeadCode?: string | null;
  treeLineAlphabet?: string | null;
  paymentVerified: boolean;
  paymentVerifiedAt?: string | null;
  status: string;
  approvalStatus: string;
  legacyMigrationRequired: boolean;
  employeeId?: string | null;
  username?: string | null;
  department?: string | null;
  employeeRole?: string | null;
  mustChangePassword?: boolean;
  createdBy?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// Held strictly in memory — cleared on logout or page reload
let inMemoryCsrfToken: string | null = null;

export function setInMemoryCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getInMemoryCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

async function apiRequest<T>(
  url: string,
  init: RequestInit = {}
): Promise<ApiResponse<T>> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'ElevaPortal');
  if (inMemoryCsrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  try {
    const res = await fetch(url, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
    const text = await res.text();
    let json: Record<string, any> = {};
    let parsedJson = false;
    if (text) {
      try {
        json = JSON.parse(text);
        parsedJson = true;
      } catch {
        json = {};
      }
    }

    if (!res.ok) {
      if (res.status === 401) {
        inMemoryCsrfToken = null;
      }
      const unavailable = res.status === 503 && json?.code === 'DATABASE_NOT_CONFIGURED';
      const fallbackError =
        res.status === 404 && !parsedJson
          ? 'Backend API endpoint was not found on this server. Please make sure the Express server (server.ts) is running.'
          : !parsedJson && text.trim().length > 0 && !text.trim().startsWith('<')
          ? text.trim().slice(0, 200)
          : `Request failed (${res.status}).`;
      return {
        ok: false,
        status: res.status,
        code: json?.code || (!parsedJson && res.status === 404 ? 'API_ROUTE_UNAVAILABLE' : undefined),
        error: json?.error || fallbackError,
        unavailable,
      };
    }

    if (!parsedJson && text) {
      return {
        ok: false,
        status: res.status,
        code: 'INVALID_SERVER_RESPONSE',
        error: 'The server returned an unexpected response format. Please verify the backend API server is running.',
        unavailable: false,
      };
    }

    return { ok: true, status: res.status, data: json as T };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_UNAVAILABLE',
      error: 'Could not reach the backend server.',
      unavailable: true,
    };
  }
}

export const securityApi = {
  getHealth: () => apiRequest<ServerHealthPayload>('/api/health'),

  getSession: () =>
    apiRequest<{
      account: ServerSafeAccountDto;
      limits: ServerLimitSummaryDto | null;
      mustChangePassword?: boolean;
      profileCompleted?: boolean;
      expiresAt: string;
    }>('/api/auth/session'),

  async customerLogin(identifier: string, password: string) {
    const res = await apiRequest<{
      account: ServerSafeAccountDto;
      limits: ServerLimitSummaryDto | null;
      mustChangePassword?: boolean;
      profileCompleted?: boolean;
      csrfToken: string;
      expiresAt: string;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    if (res.ok && res.data?.csrfToken) {
      inMemoryCsrfToken = res.data.csrfToken;
    }
    return res;
  },

  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) {
    const res = await apiRequest<{
      success: boolean;
      message: string;
      account: ServerSafeAccountDto;
      mustChangePassword: boolean;
      profileCompleted?: boolean;
      csrfToken: string;
      expiresAt: string;
    }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok && res.data?.csrfToken) {
      inMemoryCsrfToken = res.data.csrfToken;
    }
    return res;
  },

  completeProfile: (payload: {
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
  }) =>
    apiRequest<{
      success: boolean;
      message: string;
      account: ServerSafeAccountDto;
      profileCompleted: boolean;
    }>('/api/auth/complete-profile', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  async adminLogin(userNumber: string, password: string) {
    const res = await apiRequest<{
      account: ServerSafeAccountDto;
      csrfToken: string;
      expiresAt: string;
    }>('/api/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ userNumber, password }),
    });
    if (res.ok && res.data?.csrfToken) {
      inMemoryCsrfToken = res.data.csrfToken;
    }
    return res;
  },

  getAdminSetupStatus: () =>
    apiRequest<{
      claimAvailable: boolean;
      ownerUserNumber: string;
      reason: 'NO_ADMIN_ACCOUNT' | 'ENV_BOOTSTRAP_CONFIGURED' | 'ADMIN_ALREADY_EXISTS';
    }>('/api/auth/admin/setup-status'),

  async claimOwnerAdmin(payload: {
    userNumber: string;
    newPassword: string;
    confirmPassword: string;
    fullName?: string;
    phone?: string;
    email?: string;
  }) {
    const res = await apiRequest<{
      account: ServerSafeAccountDto;
      csrfToken: string;
      expiresAt: string;
      setupLocked: boolean;
    }>('/api/auth/admin/claim-owner', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok && res.data?.csrfToken) {
      inMemoryCsrfToken = res.data.csrfToken;
    }
    return res;
  },

  setupPassword: (payload: {
    userNumber: string;
    fullName: string;
    phone: string;
    activationCode?: string;
    newPassword: string;
    confirmPassword: string;
  }) =>
    apiRequest<{ success: boolean; account: ServerSafeAccountDto; notice: string }>(
      '/api/auth/password-setup',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  async logout() {
    const res = await apiRequest<{ success: boolean }>('/api/auth/logout', { method: 'POST' });
    inMemoryCsrfToken = null;
    return res;
  },

  getMyLimits: () =>
    apiRequest<{ limits: ServerLimitSummaryDto | null; history: any[] }>('/api/limits/me'),

  getOrders: () => apiRequest<{ orders: any[] }>('/api/orders'),

  createOrder: (payload: {
    idempotencyKey?: string;
    shippingAddress: string;
    contactPhone: string;
    customerNotes?: string;
    items: Array<{ productId: string; variantId?: string; quantity: number }>;
  }) =>
    apiRequest<{ order: any; idempotentReplay: boolean; limits: ServerLimitSummaryDto | null }>(
      '/api/orders',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  cancelOrder: (orderId: string, reason?: string) =>
    apiRequest<{ order: any }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  adminApproveOrder: (orderId: string, items?: Array<{ itemId: string; approvedQty: number }>) =>
    apiRequest<{ order: any }>(`/api/admin/orders/${encodeURIComponent(orderId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(items ? { items } : {}),
    }),

  adminRejectOrder: (orderId: string, reason: string) =>
    apiRequest<{ order: any }>(`/api/admin/orders/${encodeURIComponent(orderId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  adminDispatchOrder: (
    orderId: string,
    partialItems?: Array<{ productId: string; variantId?: string; dispatchQuantity: number }>
  ) =>
    apiRequest<{ order: any }>(`/api/admin/orders/${encodeURIComponent(orderId)}/dispatch`, {
      method: 'POST',
      body: JSON.stringify(partialItems ? { partialItems } : {}),
    }),

  adminConfigureLimit: (
    accountId: string,
    payload: {
      approvedLimitAmount: number;
      maxTotalQuantity?: number | null;
      validFrom?: string | null;
      validUntil?: string | null;
      renewalPeriod?: 'monthly' | 'quarterly' | 'annual' | 'none';
      reason?: string;
    }
  ) =>
    apiRequest<{ limits: ServerLimitSummaryDto }>(
      `/api/admin/customers/${encodeURIComponent(accountId)}/limits`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  adminVerifyPayment: (accountId: string, verified: boolean, paymentReference?: string) =>
    apiRequest<{ account: ServerSafeAccountDto }>(
      `/api/admin/customers/${encodeURIComponent(accountId)}/payment-verify`,
      {
        method: 'POST',
        body: JSON.stringify({ verified, paymentReference }),
      }
    ),

  adminCreateCustomer: (payload: {
    userNumber: string;
    fullName: string;
    businessName?: string;
    phone: string;
    email?: string;
    packageCategory: 'C' | 'B' | 'F';
    pricingCategory: 'cat1' | 'cat2' | 'cat3';
    treeLineHeadCode?: string;
    treeLineAlphabet?: string;
    activationCode?: string;
  }) =>
    apiRequest<{ account: ServerSafeAccountDto }>('/api/admin/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminListCustomers: (filter: { search?: string; status?: string } = {}) => {
    const params = new URLSearchParams();
    if (filter.search) params.set('search', filter.search);
    if (filter.status) params.set('status', filter.status);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<{ customers: ServerSafeAccountDto[] }>(`/api/admin/customers${qs}`);
  },

  adminResetCustomerPassword: (accountId: string) =>
    apiRequest<{
      accountId: string;
      activationCode: string;
      expiresAt: string;
      notice: string;
    }>(`/api/admin/customers/${encodeURIComponent(accountId)}/password-reset`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  adminIssueCustomerCredentials: (payload: {
    accountId?: string;
    userNumber?: string;
    fullName?: string;
    businessName?: string;
    phone?: string;
    email?: string;
    packageCategory?: 'C' | 'B' | 'F';
    pricingCategory?: 'cat1' | 'cat2' | 'cat3';
    treeLineHeadCode?: string;
    treeLineAlphabet?: string;
    paymentVerified: true;
    paymentReference?: string;
    expiresInHours?: number;
  }) =>
    apiRequest<{
      account: ServerSafeAccountDto;
      userNumber: string;
      temporaryPassword: string;
      expiresAt: string;
      shownOnce: boolean;
      notice: string;
    }>('/api/admin/customers/issue-credentials', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminResetCustomerTempPassword: (accountId: string, expiresInHours = 48) =>
    apiRequest<{
      account: ServerSafeAccountDto;
      userNumber: string;
      temporaryPassword: string;
      expiresAt: string;
      shownOnce: boolean;
      notice: string;
    }>(`/api/admin/customers/${encodeURIComponent(accountId)}/reset-temp-password`, {
      method: 'POST',
      body: JSON.stringify({ expiresInHours }),
    }),

  adminSetCustomerStatus: (
    accountId: string,
    status: 'active' | 'suspended' | 'inactive',
    reason?: string
  ) =>
    apiRequest<{ account: ServerSafeAccountDto }>(
      `/api/admin/customers/${encodeURIComponent(accountId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      }
    ),

  adminListEmployees: (search?: string) => {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    return apiRequest<{ employees: ServerSafeAccountDto[] }>(`/api/admin/employees${qs}`);
  },

  adminCreateEmployee: (payload: {
    fullName: string;
    phone: string;
    employeeRole: string;
    department?: string;
    employeeId?: string;
    username?: string;
  }) =>
    apiRequest<{
      account: ServerSafeAccountDto;
      employeeId: string;
      username: string;
      temporaryPassword: string;
      notice: string;
    }>('/api/admin/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminSetEmployeeStatus: (accountId: string, active: boolean) =>
    apiRequest<{ account: ServerSafeAccountDto }>(
      `/api/admin/employees/${encodeURIComponent(accountId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      }
    ),

  adminResetEmployeePassword: (accountId: string) =>
    apiRequest<{
      account: ServerSafeAccountDto;
      employeeId: string;
      username: string;
      temporaryPassword: string;
      notice: string;
    }>(`/api/admin/employees/${encodeURIComponent(accountId)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  adminForceEmployeePasswordChange: (accountId: string) =>
    apiRequest<{ account: ServerSafeAccountDto }>(
      `/api/admin/employees/${encodeURIComponent(accountId)}/force-password-change`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    ),

  adminGetLimitAudit: (accountId?: string, orderId?: string) => {
    const qs = new URLSearchParams();
    if (accountId) qs.set('accountId', accountId);
    if (orderId) qs.set('orderId', orderId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<{ events: any[] }>(`/api/admin/limits/audit${suffix}`);
  },

  adminGenerateCalculationStatement: (payload: {
    purchaseReference: string;
    accountId: string;
    monthKey: string;
    packageCode: 'C' | 'B' | 'F';
    isDirectPartnerPurchase: boolean;
    enableOptionalL6: boolean;
    activeGpgType: 'none' | 'personal' | 'team';
    gpgPersonalPaidPaise: number;
    gpgTeamPaidPaise: number;
    applyTdsToGpgBalance?: boolean;
  }) =>
    apiRequest<{
      engine: string;
      realPayoutsEnabled: boolean;
      incomeStatus: string;
      productEntitlementIsCashIncome: boolean;
      gpgDoubleCounted: boolean;
      statement: any;
      pendingOwnerDecisions: Array<{ code: string; message: string }>;
    }>('/api/admin/authoritative/calculation-statement', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminGetL6Setting: (environment: 'production' | 'sandbox' = 'production') =>
    apiRequest<{
      l6Control: {
        environment: 'production' | 'sandbox';
        enabled: boolean;
        updatedBy: string | null;
        updatedAt: string | null;
        reason: string | null;
        source: 'audit_logs' | 'default_disabled';
      };
    }>(`/api/admin/income/l6-setting?environment=${encodeURIComponent(environment)}`),

  adminSetL6Setting: (payload: {
    environment: 'production' | 'sandbox';
    enabled: boolean;
    reason: string;
  }) =>
    apiRequest<{
      l6Control: {
        environment: 'production' | 'sandbox';
        enabled: boolean;
        updatedBy: string | null;
        updatedAt: string | null;
        reason: string | null;
        source: 'audit_logs' | 'default_disabled';
      };
    }>('/api/admin/income/l6-setting', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminGetIncomeFeasibility: () =>
    apiRequest<{
      feasibility: any;
      realPayoutsEnabled: boolean;
      ownerApproved: boolean;
    }>('/api/admin/income/feasibility'),

  getMyTokenLedger: (environment: 'production' | 'sandbox' = 'production') =>
    apiRequest<{
      environment: string;
      accountId: string;
      unitDescription: string;
      balancePaise: number;
      totalCreditedPaise: number;
      totalDebitedPaise: number;
      realBankPayoutsEnabled: boolean;
      entries: any[];
    }>(`/api/wallet/me/tokens?environment=${encodeURIComponent(environment)}`),

  adminGetMemberTokenLedger: (accountId: string, environment: 'production' | 'sandbox' = 'production') =>
    apiRequest<{
      environment: string;
      accountId: string;
      unitDescription: string;
      balancePaise: number;
      totalCreditedPaise: number;
      totalDebitedPaise: number;
      realBankPayoutsEnabled: boolean;
      entries: any[];
    }>(`/api/admin/wallet/${encodeURIComponent(accountId)}/tokens?environment=${encodeURIComponent(environment)}`),

  adminReconcileLedgers: (environment: 'production' | 'sandbox' = 'production', monthKey?: string) =>
    apiRequest<any>('/api/admin/income/reconcile', {
      method: 'POST',
      body: JSON.stringify({ environment, monthKey }),
    }),

  adminGetCompanyReconciliation: (environment: 'production' | 'sandbox' = 'production', monthKey?: string) =>
    apiRequest<{ reconciliation: any }>(
      `/api/admin/income/company-reconciliation?environment=${encodeURIComponent(environment)}${monthKey ? `&monthKey=${encodeURIComponent(monthKey)}` : ''}`
    ),

  adminGetMemberFullStatement: (accountId: string, environment: 'production' | 'sandbox' = 'production') =>
    apiRequest<{ statement: any }>(
      `/api/admin/income/member-statement/${encodeURIComponent(accountId)}?environment=${encodeURIComponent(environment)}`
    ),

  getMyFullStatement: (environment: 'production' | 'sandbox' = 'production') =>
    apiRequest<{ statement: any }>(
      `/api/wallet/me/full-statement?environment=${encodeURIComponent(environment)}`
    ),

  adminRecordGpgRenewal: (payload: {
    environment: 'production' | 'sandbox';
    accountId: string;
    monthKey: string;
    renewalType: 'personal' | 'team';
    amountPaise?: number;
    paymentReference: string;
    asOfDateIso: string;
    renewedAfterGrace?: boolean;
  }) =>
    apiRequest<any>('/api/admin/gpg/renewals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminPostGpgIncome: (payload: {
    environment: 'production' | 'sandbox';
    accountId: string;
    monthKey: string;
    renewalType: 'personal' | 'team';
    asOfDateIso: string;
    paymentReference: string;
  }) =>
    apiRequest<any>('/api/admin/gpg/post-income', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminPostUpgradeDelta: (payload: {
    environment: 'production' | 'sandbox';
    accountId: string;
    fromPackage: 'F' | 'B' | 'C';
    toPackage: 'F' | 'B' | 'C';
    monthKey: string;
    paymentReference: string;
  }) =>
    apiRequest<any>('/api/admin/income/upgrade', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminCreditApprovedTokens: (payload: {
    environment: 'production' | 'sandbox';
    accountId: string;
    monthKey: string;
    amountPaise: number;
    category: 'direct' | 'level' | 'l5_team_business' | 'rank' | 'gpg' | 'adjustment';
    sourceRef: string;
    reason: string;
  }) =>
    apiRequest<any>('/api/admin/tokens/credit-approved', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminReverseLedgerEntry: (payload: {
    environment: 'production' | 'sandbox';
    ledger: 'bv_ledger' | 'token_balance_ledger' | 'commission_ledger_entries';
    originalId: string;
    reason: string;
  }) =>
    apiRequest<any>('/api/admin/income/reverse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminValidateTaxConfig: (payload: {
    gstPackageBps: { F: number; B: number; C: number };
    tdsRateBps: number;
    tdsSection: string | null;
    gpgTdsApplicable: boolean | null;
    effectiveDateIso: string | null;
    verifiedByOwner: boolean;
    caSignOffReference: string | null;
  }) =>
    apiRequest<{
      validation: { canActivate: boolean; status: string; blockers: string[] };
      activationBlocked: boolean;
      ownerApproved: boolean;
      realPayoutsEnabled: boolean;
    }>('/api/admin/tax-config/validate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getCategoriesFromPg: () =>
    apiRequest<{ categories: any[]; source: string }>('/api/categories'),

  adminGetOrdersFromPg: (status?: string) =>
    apiRequest<{ orders: any[]; source: string }>(
      `/api/admin/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`
    ),

  getAdminAccountSecurity: () =>
    apiRequest<{
      account: ServerSafeAccountDto & { adminRoleCode?: string | null };
      passwordUpdatedAt: string | null;
      recovery: {
        mode: 'cli_only' | 'trusted_terminal_challenge';
        emailOtpConfigured: boolean;
        publicUserIdResetAllowed: boolean;
        cliCommand: string;
        note: string;
      };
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
    }>('/api/admin/account/security'),

  checkAdminUserIdAvailability: (userNumber: string) =>
    apiRequest<{ normalized: string; available: boolean; isCurrent: boolean; validFormat: boolean; message?: string }>(
      `/api/admin/account/check-user-id?userNumber=${encodeURIComponent(userNumber)}`
    ),

  async changeAdminUserId(payload: { newUserNumber: string; currentPassword: string }) {
    const res = await apiRequest<{
      success: boolean;
      message: string;
      previousUserNumber: string;
      account: ServerSafeAccountDto;
      csrfToken: string;
      expiresAt: string;
    }>('/api/admin/account/change-user-id', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok && res.data?.csrfToken) {
      inMemoryCsrfToken = res.data.csrfToken;
    }
    return res;
  },

  verifyAdminRecoveryChallenge: (payload: { currentUserNumber: string; recoveryCode: string }) =>
    apiRequest<{
      verified: boolean;
      currentUserNumber: string;
      role: string;
      immutableAccountIdMasked: string;
      expiresAt: string;
    }>('/api/auth/admin/recovery/verify-challenge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  async completeOwnerAuthorizedAdminReset(payload: {
    currentUserNumber: string;
    recoveryCode: string;
    newUserNumber: string;
    newPassword: string;
    confirmPassword: string;
    confirmed: true;
  }) {
    const res = await apiRequest<{
      success: boolean;
      message: string;
      previousUserNumber: string;
      newUserNumber: string;
      revokedSessionCount: number;
      requiresFreshLogin: boolean;
    }>('/api/auth/admin/recovery/complete-reset', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      inMemoryCsrfToken = null;
    }
    return res;
  },
};
