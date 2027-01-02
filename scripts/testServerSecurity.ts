/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Automated HTTP Security Verification Suite for ELEVA TEXTILE PVT LTD
 *
 * IMPORTANT:
 *  - TestTransactionalStore below exists STRICTLY inside this test script to verify
 *    Express middleware, auth, sessions, CSRF, rate limiting, Zod validation, RBAC,
 *    idempotency, concurrency locking, and balance transitions over real HTTP fetch().
 *  - Production server.ts NEVER falls back to an in-memory store; it returns
 *    503 DATABASE_NOT_CONFIGURED until real PostgreSQL credentials are provided.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServerApp } from '../src/server/app.ts';
import { PostgresPackageLimitStore } from '../src/server/pgStore.ts';
import {
  generateId,
  hashActivationCode,
  hashPasswordScrypt,
  roundMoney,
  sha256Hex,
} from '../src/server/crypto.ts';
import {
  AuthoritativeBackendStore,
  DispatchOrderInput,
  LimitEventType,
  OrderCreateInput,
  PackageCategory,
  PricingCategory,
  RateLimitCheckResult,
  SafeAccountProfile,
  ServerAccount,
  ServerEntitlement,
  ServerLimitEvent,
  ServerLimitSummary,
  ServerOrder,
  ServerOrderItem,
  ServerRole,
  ServerSession,
  StoreActionResult,
  computeServerLimitSummary,
  sanitizeAccount,
} from '../src/server/storeTypes.ts';

interface CatalogProduct {
  id: string;
  sku: string;
  name: string;
  unitPriceByCat: Record<PricingCategory, number>;
  gstRate: number;
  isActive: boolean;
}

/**
 * TEST-ONLY transactional store with per-account async lock mutexes simulating
 * PostgreSQL row locks (SELECT ... FOR UPDATE).
 */
class TestTransactionalStore implements AuthoritativeBackendStore {
  public readonly backendKind = 'test_memory' as const;

  public accounts = new Map<string, ServerAccount>();
  public sessions = new Map<string, ServerSession>();
  public rateLimits = new Map<string, { count: number; windowStart: number; lockedUntil: number | null }>();
  public entitlements = new Map<string, ServerEntitlement>();
  public orders = new Map<string, ServerOrder>();
  public limitEvents: ServerLimitEvent[] = [];
  public products = new Map<string, CatalogProduct>();
  private orderSeq = 0;
  private locks = new Map<string, Promise<void>>();

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(key, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === next) {
        this.locks.delete(key);
      }
    }
  }

  private pushEvent(params: {
    ent: ServerEntitlement;
    orderId?: string | null;
    eventType: LimitEventType;
    amountInvolved: number;
    qtyInvolved: number;
    prev: { approvedLimitAmount: number; usedAmount: number; reservedAmount: number };
    next: { approvedLimitAmount: number; usedAmount: number; reservedAmount: number };
    actorId: string;
    actorRole: 'customer' | 'admin' | 'system';
    referenceId: string;
    reason: string;
  }) {
    this.limitEvents.push(
      Object.freeze({
        id: generateId('ple'),
        entitlementId: params.ent.id,
        orderId: params.orderId ?? null,
        accountId: params.ent.accountId,
        eventType: params.eventType,
        amountInvolved: roundMoney(params.amountInvolved),
        qtyInvolved: Math.max(0, Math.floor(params.qtyInvolved)),
        prevApprovedAmount: roundMoney(params.prev.approvedLimitAmount),
        prevUsedAmount: roundMoney(params.prev.usedAmount),
        prevReservedAmount: roundMoney(params.prev.reservedAmount),
        newApprovedAmount: roundMoney(params.next.approvedLimitAmount),
        newUsedAmount: roundMoney(params.next.usedAmount),
        newReservedAmount: roundMoney(params.next.reservedAmount),
        actorId: params.actorId,
        actorRole: params.actorRole,
        referenceId: params.referenceId,
        reason: params.reason,
        createdAt: new Date().toISOString(),
      })
    );
  }

  async findAccountByUserNumber(userNumber: string): Promise<ServerAccount | null> {
    const norm = userNumber.trim().toUpperCase();
    for (const acc of this.accounts.values()) {
      if (acc.userNumber.trim().toUpperCase() === norm) return { ...acc };
    }
    return null;
  }

  async findAccountByIdentifier(identifier: string): Promise<ServerAccount | null> {
    const clean = identifier.trim();
    const upper = clean.toUpperCase();
    const lower = clean.toLowerCase();
    for (const acc of this.accounts.values()) {
      if (
        acc.userNumber.trim().toUpperCase() === upper ||
        (acc.employeeId && acc.employeeId.trim().toUpperCase() === upper) ||
        (acc.username && acc.username.trim().toLowerCase() === lower)
      ) {
        return { ...acc };
      }
    }
    return null;
  }

  async findAccountById(accountId: string): Promise<ServerAccount | null> {
    const acc = this.accounts.get(accountId);
    return acc ? { ...acc } : null;
  }

  async recordLoginSuccess(accountId: string): Promise<void> {
    const acc = this.accounts.get(accountId);
    if (acc) {
      acc.lastLoginAt = new Date().toISOString();
      acc.updatedAt = new Date().toISOString();
    }
  }

  async ensureBootstrapAdmin(params: {
    userNumber: string;
    passwordHash: string;
    fullName?: string;
    phone?: string;
    email?: string;
  }): Promise<StoreActionResult<{ account: ServerAccount; action: 'created' | 'unchanged' }>> {
    const norm = params.userNumber.trim().toUpperCase();
    if (!norm || norm.length > 64) {
      return { ok: false, status: 400, code: 'INVALID_ADMIN_USER_NUMBER', error: 'Invalid ADMIN_USER_NUMBER.' };
    }
    if (!params.passwordHash.startsWith('$scrypt$')) {
      return { ok: false, status: 400, code: 'INVALID_PASSWORD_HASH', error: 'Must be scrypt hash.' };
    }
    return this.withLock(`bootstrap_admin:${norm}`, async () => {
      const existing = await this.findAccountByUserNumber(norm);
      if (existing) {
        if (existing.role !== 'admin' || existing.status !== 'active' || existing.isArchived) {
          return {
            ok: false,
            status: 409,
            code: 'ADMIN_BOOTSTRAP_CONFLICT',
            error: 'Existing non-admin, inactive, or archived account uses ADMIN_USER_NUMBER.',
          };
        }
        return { ok: true, status: 200, data: { account: existing, action: 'unchanged' } };
      }
      const now = new Date().toISOString();
      const acc: ServerAccount = {
        id: generateId('adm'),
        userNumber: norm,
        role: 'admin',
        fullName: (params.fullName || 'Eleva Administrator').trim(),
        businessName: 'ELEVA TEXTILE PVT LTD',
        phone: (params.phone || '0000000000').trim(),
        email: params.email ?? null,
        packageCategory: 'F',
        pricingCategory: 'cat3',
        paymentVerified: true,
        paymentVerifiedAt: now,
        paymentVerifiedBy: 'env_bootstrap',
        passwordHash: params.passwordHash,
        legacyMigrationRequired: false,
        mustChangePassword: false,
        status: 'active',
        approvalStatus: 'approved',
        isArchived: false,
        createdBy: 'env_bootstrap',
        createdAt: now,
        updatedAt: now,
      };
      this.accounts.set(acc.id, acc);
      return { ok: true, status: 201, data: { account: { ...acc }, action: 'created' } };
    });
  }

  async createCustomerAccount(params: {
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
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const existing = await this.findAccountByUserNumber(params.userNumber);
    if (existing) {
      return { ok: false, status: 409, code: 'DUPLICATE_USER_NUMBER', error: 'User ID already exists.' };
    }
    const now = new Date().toISOString();
    const acc: ServerAccount = {
      id: generateId('acc'),
      userNumber: params.userNumber.trim().toUpperCase(),
      role: 'customer',
      fullName: params.fullName.trim(),
      businessName: params.businessName ?? null,
      phone: params.phone.trim(),
      email: params.email ?? null,
      packageCategory: params.packageCategory,
      pricingCategory: params.pricingCategory,
      treeLineHeadCode: params.treeLineHeadCode ?? null,
      treeLineAlphabet: params.treeLineAlphabet ?? null,
      paymentVerified: false,
      paymentVerifiedAt: null,
      paymentVerifiedBy: null,
      paymentReference: null,
      passwordHash: null,
      legacyMigrationRequired: false,
      activationCodeHash: params.activationCodeHash ?? null,
      activationExpiresAt: params.activationExpiresAt ?? null,
      status: 'pending_activation',
      approvalStatus: 'pending',
      isArchived: false,
    mustChangePassword: false,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(acc.id, acc);
    return { ok: true, status: 201, data: sanitizeAccount(acc) };
  }

  async completePasswordSetup(params: {
    userNumber: string;
    fullName: string;
    phone: string;
    activationCode?: string;
    newPasswordHash: string;
    verifyActivationCodeFn: (code: string, hash: string | null | undefined) => Promise<boolean>;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const found = await this.findAccountByUserNumber(params.userNumber);
    if (!found) {
      return { ok: false, status: 400, code: 'SETUP_VERIFICATION_FAILED', error: 'Account details could not be verified.' };
    }
    const acc = this.accounts.get(found.id)!;
    if (acc.role !== 'customer' || acc.isArchived || acc.status === 'rejected' || acc.status === 'suspended') {
      return { ok: false, status: 403, code: 'ACCOUNT_INELIGIBLE', error: 'Account not eligible.' };
    }
    if (!acc.paymentVerified) {
      return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Payment must be verified first.' };
    }
    const normPhone = (s: string) => s.replace(/\D/g, '');
    if (
      acc.fullName.trim().toLowerCase() !== params.fullName.trim().toLowerCase() ||
      normPhone(acc.phone) !== normPhone(params.phone)
    ) {
      return { ok: false, status: 400, code: 'SETUP_VERIFICATION_FAILED', error: 'Account details could not be verified.' };
    }
    if (acc.activationCodeHash) {
      if (acc.activationExpiresAt && Date.now() > Date.parse(acc.activationExpiresAt)) {
        return { ok: false, status: 403, code: 'ACTIVATION_EXPIRED', error: 'Activation code expired.' };
      }
      const ok = await params.verifyActivationCodeFn(params.activationCode || '', acc.activationCodeHash);
      if (!ok) {
        return { ok: false, status: 400, code: 'INVALID_ACTIVATION_CODE', error: 'Account details could not be verified.' };
      }
    } else if (acc.passwordHash && !acc.legacyMigrationRequired) {
      return { ok: false, status: 409, code: 'PASSWORD_ALREADY_SET', error: 'Password already set.' };
    }
    acc.passwordHash = params.newPasswordHash;
    acc.legacyMigrationRequired = false;
    acc.activationCodeHash = null;
    acc.activationExpiresAt = null;
    acc.status = 'active';
    acc.approvalStatus = 'approved';
    acc.updatedAt = new Date().toISOString();
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async adminResetCustomerPassword(params: {
    accountId: string;
    activationCodeHash: string;
    activationExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<{ accountId: string; expiresAt: string }>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer not found.' };
    acc.passwordHash = null;
    acc.activationCodeHash = params.activationCodeHash;
    acc.activationExpiresAt = params.activationExpiresAt;
    acc.status = 'pending_activation';
    acc.updatedAt = new Date().toISOString();
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: { accountId: acc.id, expiresAt: params.activationExpiresAt } };
  }

  async verifyCustomerPayment(params: {
    accountId: string;
    verified: boolean;
    paymentReference?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer not found.' };
    acc.paymentVerified = params.verified;
    acc.paymentVerifiedAt = params.verified ? new Date().toISOString() : null;
    acc.paymentVerifiedBy = params.verified ? params.actorId : null;
    if (params.paymentReference) acc.paymentReference = params.paymentReference;
    acc.updatedAt = new Date().toISOString();
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async issueCustomerCredentials(params: {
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
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    let acc: ServerAccount | undefined;
    if (params.accountId) {
      acc = this.accounts.get(params.accountId);
      if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      if (acc.role !== 'customer') return { ok: false, status: 400, code: 'NOT_CUSTOMER', error: 'Not a customer account.' };
    } else if (params.userNumber) {
      const found = await this.findAccountByUserNumber(params.userNumber);
      if (found) acc = this.accounts.get(found.id);
    }

    const now = new Date().toISOString();
    if (acc) {
      if (acc.role !== 'customer') {
        return { ok: false, status: 409, code: 'ROLE_CONFLICT', error: 'User ID belongs to an Admin or Employee account.' };
      }
      if (!params.accountId) {
        return {
          ok: false,
          status: 409,
          code: 'DUPLICATE_USER_NUMBER',
          error: `User ID "${params.userNumber?.trim().toUpperCase()}" is already assigned to another member.`,
        };
      }
      if (acc.isArchived || acc.status === 'suspended' || acc.status === 'rejected') {
        return { ok: false, status: 403, code: 'ACCOUNT_INELIGIBLE', error: 'Account ineligible for credentials.' };
      }
      if (params.userNumber) acc.userNumber = params.userNumber.trim().toUpperCase();
      acc.paymentVerified = true;
      acc.paymentVerifiedAt = acc.paymentVerifiedAt || now;
      acc.paymentVerifiedBy = acc.paymentVerifiedBy || params.actorId;
      if (params.paymentReference) acc.paymentReference = params.paymentReference;
      acc.passwordHash = params.tempPasswordHash;
      acc.mustChangePassword = true;
      acc.tempPasswordExpiresAt = params.tempPasswordExpiresAt;
      acc.tempPasswordUsedAt = null;
      acc.legacyMigrationRequired = false;
      acc.activationCodeHash = null;
      acc.activationExpiresAt = null;
      acc.status = 'active_pending_password_change';
      acc.approvalStatus = 'approved';
      acc.updatedAt = now;
      await this.revokeAllSessionsForAccount(acc.id);
      return { ok: true, status: 200, data: sanitizeAccount(acc) };
    }

    if (!params.fullName?.trim() || !params.phone?.trim()) {
      return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Full name and phone are required.' };
    }
    const pkg: PackageCategory = params.packageCategory ?? 'C';
    const pricing: PricingCategory = params.pricingCategory ?? (pkg === 'C' ? 'cat1' : pkg === 'B' ? 'cat2' : 'cat3');
    const resolvedUserNumber =
      params.userNumber?.trim().toUpperCase() || `ELV-${pkg}-${String(this.accounts.size + 1).padStart(4, '0')}`;
    const created: ServerAccount = {
      id: generateId('acc'),
      userNumber: resolvedUserNumber,
      role: 'customer',
      fullName: params.fullName.trim(),
      businessName: params.businessName ?? null,
      phone: params.phone.trim(),
      email: params.email ?? null,
      packageCategory: pkg,
      pricingCategory: pricing,
      treeLineHeadCode: params.treeLineHeadCode ?? null,
      treeLineAlphabet: params.treeLineAlphabet ?? null,
      paymentVerified: true,
      paymentVerifiedAt: now,
      paymentVerifiedBy: params.actorId,
      paymentReference: params.paymentReference ?? null,
      passwordHash: params.tempPasswordHash,
      legacyMigrationRequired: false,
      mustChangePassword: true,
      tempPasswordExpiresAt: params.tempPasswordExpiresAt,
      tempPasswordUsedAt: null,
      status: 'active_pending_password_change',
      approvalStatus: 'approved',
      isArchived: false,
      createdBy: params.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(created.id, created);
    return { ok: true, status: 201, data: sanitizeAccount(created) };
  }

  async resetCustomerTempPassword(params: {
    accountId: string;
    tempPasswordHash: string;
    tempPasswordExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
    if (acc.role !== 'customer') return { ok: false, status: 400, code: 'NOT_CUSTOMER', error: 'Not a customer account.' };
    if (!acc.paymentVerified) return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Payment not verified.' };
    if (acc.isArchived || acc.status === 'suspended' || acc.status === 'rejected') {
      return { ok: false, status: 403, code: 'ACCOUNT_INELIGIBLE', error: 'Account ineligible.' };
    }
    acc.passwordHash = params.tempPasswordHash;
    acc.mustChangePassword = true;
    acc.tempPasswordExpiresAt = params.tempPasswordExpiresAt;
    acc.tempPasswordUsedAt = null;
    acc.activationCodeHash = null;
    acc.activationExpiresAt = null;
    acc.status = 'active_pending_password_change';
    acc.approvalStatus = 'approved';
    acc.updatedAt = new Date().toISOString();
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async listCustomers(filter: { search?: string; status?: string }): Promise<SafeAccountProfile[]> {
    const q = (filter.search || '').trim().toLowerCase();
    const st = (filter.status || '').trim().toLowerCase();
    const out: SafeAccountProfile[] = [];
    for (const acc of this.accounts.values()) {
      if (acc.role !== 'customer' || acc.isArchived) continue;
      if (st && st !== 'all' && acc.status.toLowerCase() !== st) continue;
      if (q) {
        const hay = `${acc.userNumber} ${acc.fullName} ${acc.businessName || ''} ${acc.phone} ${acc.email || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(sanitizeAccount(acc));
    }
    return out;
  }

  async completeMemberProfile(params: {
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
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc || acc.role !== 'customer' || acc.isArchived) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
    }
    if (acc.status === 'suspended' || acc.status === 'inactive' || acc.status === 'rejected') {
      return { ok: false, status: 403, code: 'ACCOUNT_INACTIVE', error: 'Account is not active.' };
    }
    if (acc.mustChangePassword) {
      return { ok: false, status: 403, code: 'PASSWORD_CHANGE_REQUIRED', error: 'Change your temporary password first.' };
    }
    const now = new Date().toISOString();
    acc.fullName = params.fullName.trim();
    acc.phone = params.phone.trim();
    if (params.email !== undefined) acc.email = params.email.trim() || null;
    if (params.businessName !== undefined) acc.businessName = params.businessName.trim() || null;
    acc.address = params.address.trim();
    acc.city = params.city.trim();
    acc.state = params.state.trim();
    acc.postalCode = params.postalCode.trim();
    if (params.alternatePhone !== undefined) acc.alternatePhone = params.alternatePhone.trim() || null;
    if (params.nomineeName !== undefined) acc.nomineeName = params.nomineeName.trim() || null;
    acc.profileCompletedAt = acc.profileCompletedAt ?? now;
    acc.updatedAt = now;
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async setCustomerAccountStatus(params: {
    accountId: string;
    status: 'active' | 'suspended' | 'inactive';
    reason?: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
    if (acc.role !== 'customer') return { ok: false, status: 400, code: 'NOT_CUSTOMER', error: 'Not a customer account.' };
    acc.status = params.status;
    acc.updatedAt = new Date().toISOString();
    if (params.status !== 'active') {
      await this.revokeAllSessionsForAccount(acc.id);
    }
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async completeForcedPasswordChange(params: {
    accountId: string;
    newPasswordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Account not found.' };
    if (acc.isArchived || acc.status === 'inactive' || acc.status === 'suspended' || acc.status === 'rejected') {
      return { ok: false, status: 403, code: 'ACCOUNT_INACTIVE', error: 'Account is inactive.' };
    }
    acc.passwordHash = params.newPasswordHash;
    acc.mustChangePassword = false;
    acc.tempPasswordExpiresAt = null;
    acc.tempPasswordUsedAt = new Date().toISOString();
    acc.legacyMigrationRequired = false;
    acc.status = 'active';
    acc.approvalStatus = 'approved';
    acc.updatedAt = new Date().toISOString();
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async listEmployees(filter: { search?: string }): Promise<SafeAccountProfile[]> {
    const q = (filter.search || '').trim().toLowerCase();
    return Array.from(this.accounts.values())
      .filter((a) => a.role === 'employee' && !a.isArchived)
      .filter((a) => {
        if (!q) return true;
        return (
          a.fullName.toLowerCase().includes(q) ||
          (a.username || '').toLowerCase().includes(q) ||
          (a.employeeId || '').toLowerCase().includes(q)
        );
      })
      .map(sanitizeAccount);
  }

  async createEmployeeAccount(params: {
    fullName: string;
    phone: string;
    employeeRole: string;
    department?: string;
    employeeId?: string;
    username?: string;
    passwordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const cleanName = params.fullName.trim().replace(/\s+/g, ' ');
    const cleanPhoneDigits = params.phone.replace(/\D/g, '');
    let empId = (params.employeeId || '').trim().toUpperCase();
    if (empId) {
      const dup = Array.from(this.accounts.values()).some(
        (a) => (a.employeeId || '').toUpperCase() === empId || a.userNumber.toUpperCase() === empId
      );
      if (dup) return { ok: false, status: 409, code: 'DUPLICATE_EMPLOYEE_ID', error: 'Employee ID already exists.' };
    } else {
      let seq = Array.from(this.accounts.values()).filter((a) => a.role === 'employee').length + 1;
      empId = `EMP-${String(seq).padStart(4, '0')}`;
      while (Array.from(this.accounts.values()).some((a) => a.userNumber.toUpperCase() === empId)) {
        seq += 1;
        empId = `EMP-${String(seq).padStart(4, '0')}`;
      }
    }
    let username = (params.username || '').trim().toLowerCase();
    if (username) {
      const dupU = Array.from(this.accounts.values()).some((a) => (a.username || '').toLowerCase() === username);
      if (dupU) return { ok: false, status: 409, code: 'DUPLICATE_USERNAME', error: 'Username already taken.' };
    } else {
      const base = cleanName.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.') || 'employee';
      username = base;
      let i = 1;
      while (Array.from(this.accounts.values()).some((a) => (a.username || '').toLowerCase() === username)) {
        i += 1;
        username = `${base}${i}`;
      }
    }
    const dupPerson = Array.from(this.accounts.values()).some(
      (a) =>
        a.role === 'employee' &&
        !a.isArchived &&
        a.fullName.trim().toLowerCase() === cleanName.toLowerCase() &&
        a.phone.replace(/\D/g, '') === cleanPhoneDigits
    );
    if (dupPerson) {
      return { ok: false, status: 409, code: 'DUPLICATE_EMPLOYEE', error: 'Employee already exists.' };
    }
    const now = new Date().toISOString();
    const acc: ServerAccount = {
      id: generateId('emp'),
      userNumber: empId,
      employeeId: empId,
      username,
      role: 'employee',
      fullName: cleanName,
      phone: params.phone.trim(),
      employeeRole: params.employeeRole.trim(),
      department: params.department?.trim() || params.employeeRole.trim(),
      packageCategory: 'C',
      pricingCategory: 'cat1',
      paymentVerified: true,
      passwordHash: params.passwordHash,
      legacyMigrationRequired: false,
      mustChangePassword: true,
      status: 'active_pending_password_change',
      approvalStatus: 'approved',
      isArchived: false,
      createdBy: params.actorId,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(acc.id, acc);
    return { ok: true, status: 201, data: sanitizeAccount(acc) };
  }

  async setEmployeeAccountStatus(params: {
    accountId: string;
    active: boolean;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc || acc.role !== 'employee') return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Not found.' };
    acc.status = params.active ? (acc.mustChangePassword ? 'active_pending_password_change' : 'active') : 'inactive';
    acc.updatedAt = new Date().toISOString();
    if (!params.active) await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async resetEmployeePassword(params: {
    accountId: string;
    tempPasswordHash: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc || acc.role !== 'employee') return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Not found.' };
    acc.passwordHash = params.tempPasswordHash;
    acc.mustChangePassword = true;
    acc.status = 'active_pending_password_change';
    acc.updatedAt = new Date().toISOString();
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async forceEmployeePasswordChange(params: {
    accountId: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc || acc.role !== 'employee') return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Not found.' };
    acc.mustChangePassword = true;
    if (acc.status !== 'inactive') acc.status = 'active_pending_password_change';
    acc.updatedAt = new Date().toISOString();
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async getAdminAccountSecurityOverview(accountId: string) {
    const acc = this.accounts.get(accountId);
    if (!acc || acc.role !== 'admin') return null;
    return {
      account: sanitizeAccount(acc),
      passwordUpdatedAt: acc.updatedAt ?? null,
      history: [],
    };
  }

  async checkAdminUserNumberAvailability(candidateUserNumber: string, excludeAccountId: string) {
    const normalized = candidateUserNumber.trim().toUpperCase();
    for (const acc of this.accounts.values()) {
      if (acc.userNumber.trim().toUpperCase() === normalized) {
        return { normalized, available: acc.id === excludeAccountId, isCurrent: acc.id === excludeAccountId };
      }
    }
    return { normalized, available: true, isCurrent: false };
  }

  async updateAdminUserNumberInPlace(params: {
    accountId: string;
    newUserNumber: string;
    actorId: string;
  }): Promise<StoreActionResult<{ account: ServerAccount; previousUserNumber: string; revokedSessionCount: number }>> {
    const normalizedNew = params.newUserNumber.trim().toUpperCase();
    const acc = this.accounts.get(params.accountId);
    if (!acc || acc.role !== 'admin') {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Admin account not found.' };
    }
    if (acc.userNumber.trim().toUpperCase() === normalizedNew) {
      return { ok: false, status: 400, code: 'USER_ID_UNCHANGED', error: 'Unchanged.' };
    }
    for (const other of this.accounts.values()) {
      if (other.id !== acc.id && other.userNumber.trim().toUpperCase() === normalizedNew) {
        return { ok: false, status: 409, code: 'USER_ID_ALREADY_EXISTS', error: 'Duplicate.' };
      }
    }
    const previousUserNumber = acc.userNumber;
    acc.userNumber = normalizedNew;
    acc.updatedAt = new Date().toISOString();
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: { account: { ...acc }, previousUserNumber, revokedSessionCount: 0 } };
  }

  async issueAdminRecoveryChallenge() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }

  async verifyAdminRecoveryChallenge() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }

  async completeOwnerAuthorizedAdminReset() {
    return { ok: false, status: 501, code: 'NOT_IMPLEMENTED', error: 'unused' };
  }

  async createSession(params: {
    accountId: string;
    role: ServerRole;
    tokenHash: string;
    csrfTokenHash: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: string;
  }): Promise<ServerSession> {
    const now = new Date().toISOString();
    const session: ServerSession = {
      id: generateId('ses'),
      tokenHash: params.tokenHash,
      accountId: params.accountId,
      role: params.role,
      csrfTokenHash: params.csrfTokenHash,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastSeenAt: now,
      createdAt: now,
    };
    this.sessions.set(params.tokenHash, session);
    return { ...session };
  }

  async findActiveSessionByTokenHash(tokenHash: string) {
    const ses = this.sessions.get(tokenHash);
    if (!ses || ses.revokedAt || Date.parse(ses.expiresAt) <= Date.now()) return null;
    const acc = this.accounts.get(ses.accountId);
    if (!acc || acc.isArchived || ['inactive', 'suspended', 'rejected', 'archived'].includes(acc.status)) return null;
    ses.lastSeenAt = new Date().toISOString();
    return { session: { ...ses }, account: { ...acc } };
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    const ses = this.sessions.get(tokenHash);
    if (ses && !ses.revokedAt) ses.revokedAt = new Date().toISOString();
  }

  async revokeAllSessionsForAccount(accountId: string): Promise<void> {
    const now = new Date().toISOString();
    for (const ses of this.sessions.values()) {
      if (ses.accountId === accountId && !ses.revokedAt) ses.revokedAt = now;
    }
  }

  async checkRateLimit(bucketKey: string, maxAttempts: number, windowMs: number): Promise<RateLimitCheckResult> {
    const entry = this.rateLimits.get(bucketKey);
    if (!entry) return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 };
    const now = Date.now();
    if (entry.lockedUntil && entry.lockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000),
        attemptCount: entry.count,
      };
    }
    if (now - entry.windowStart > windowMs) {
      return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 };
    }
    return { allowed: entry.count < maxAttempts, retryAfterSeconds: 0, attemptCount: entry.count };
  }

  async recordRateLimitFailure(bucketKey: string, maxAttempts: number, windowMs: number, lockMs: number): Promise<RateLimitCheckResult> {
    const now = Date.now();
    const entry = this.rateLimits.get(bucketKey);
    if (!entry || now - entry.windowStart > windowMs) {
      this.rateLimits.set(bucketKey, { count: 1, windowStart: now, lockedUntil: null });
      return { allowed: 1 < maxAttempts, retryAfterSeconds: 0, attemptCount: 1 };
    }
    entry.count += 1;
    if (entry.count >= maxAttempts) {
      entry.lockedUntil = now + lockMs;
      return { allowed: false, retryAfterSeconds: Math.ceil(lockMs / 1000), attemptCount: entry.count };
    }
    return { allowed: true, retryAfterSeconds: 0, attemptCount: entry.count };
  }

  async clearRateLimit(bucketKey: string): Promise<void> {
    this.rateLimits.delete(bucketKey);
  }

  async getEntitlementForAccount(accountId: string): Promise<ServerEntitlement | null> {
    const ent = this.entitlements.get(accountId);
    return ent ? { ...ent } : null;
  }

  async configureCustomerLimit(params: {
    accountId: string;
    approvedLimitAmount: number;
    maxTotalQuantity?: number | null;
    validFrom?: string | null;
    validUntil?: string | null;
    renewalPeriod?: 'monthly' | 'quarterly' | 'annual' | 'none';
    actorId: string;
    reason: string;
  }): Promise<StoreActionResult<ServerLimitSummary>> {
    return this.withLock(`acc:${params.accountId}`, async () => {
      const acc = this.accounts.get(params.accountId);
      if (!acc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer not found.' };
      const existing = this.entitlements.get(acc.id);
      const nextApproved = roundMoney(Math.max(0, params.approvedLimitAmount));
      if (existing && nextApproved > 0 && existing.usedAmount + existing.reservedAmount > nextApproved + 0.001) {
        return { ok: false, status: 400, code: 'LIMIT_BELOW_COMMITTED', error: 'Cannot lower limit below committed balance.' };
      }
      const prev = existing ? { ...existing } : { approvedLimitAmount: 0, usedAmount: 0, reservedAmount: 0 };
      const next: ServerEntitlement = existing
        ? {
            ...existing,
            approvedLimitAmount: nextApproved,
            maxTotalQuantity: params.maxTotalQuantity !== undefined ? params.maxTotalQuantity : existing.maxTotalQuantity,
            validFrom: params.validFrom !== undefined ? params.validFrom : existing.validFrom,
            validUntil: params.validUntil !== undefined ? params.validUntil : existing.validUntil,
            renewalPeriod: params.renewalPeriod ?? existing.renewalPeriod,
            version: existing.version + 1,
            updatedAt: new Date().toISOString(),
          }
        : {
            id: `${acc.id}::${acc.packageCategory}`,
            accountId: acc.id,
            packageCategory: acc.packageCategory,
            currencyCode: 'INR',
            approvedLimitAmount: nextApproved,
            usedAmount: 0,
            reservedAmount: 0,
            maxTotalQuantity: params.maxTotalQuantity ?? null,
            usedQuantity: 0,
            reservedQuantity: 0,
            validFrom: params.validFrom ?? null,
            validUntil: params.validUntil ?? null,
            renewalPeriod: params.renewalPeriod ?? 'none',
            version: 1,
            updatedAt: new Date().toISOString(),
          };
      this.entitlements.set(acc.id, next);
      this.pushEvent({
        ent: next,
        eventType: 'LIMIT_CONFIGURED',
        amountInvolved: nextApproved,
        qtyInvolved: 0,
        prev,
        next,
        actorId: params.actorId,
        actorRole: 'admin',
        referenceId: next.id,
        reason: params.reason,
      });
      return { ok: true, status: 200, data: computeServerLimitSummary(next) };
    });
  }

  async listLimitEvents(filter: { accountId?: string; orderId?: string }): Promise<ServerLimitEvent[]> {
    return this.limitEvents.filter((ev) => {
      if (filter.accountId && ev.accountId !== filter.accountId) return false;
      if (filter.orderId && ev.orderId !== filter.orderId) return false;
      return true;
    });
  }

  async createOrderAndReserveLimit(input: OrderCreateInput): Promise<StoreActionResult<ServerOrder>> {
    return this.withLock(`acc:${input.accountId}`, async () => {
      const acc = this.accounts.get(input.accountId);
      if (!acc) return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', error: 'Account not found.' };
      if (!acc.paymentVerified || acc.status !== 'active' || acc.approvalStatus !== 'approved') {
        return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Payment not verified or account inactive.' };
      }

      // Idempotency check
      if (input.idempotencyKey) {
        for (const o of this.orders.values()) {
          if (o.accountId === acc.id && o.idempotencyKey === input.idempotencyKey) {
            return { ok: true, status: 200, idempotentReplay: true, data: structuredClone(o) };
          }
        }
      }

      const ent = this.entitlements.get(acc.id);
      if (!ent) return { ok: false, status: 403, code: 'NO_PACKAGE_LIMIT', error: 'No package limit configured.' };
      const summary = computeServerLimitSummary(ent);
      if (summary.isExpired || summary.isNotYetValid) {
        return { ok: false, status: 403, code: 'LIMIT_OUTSIDE_VALIDITY', error: 'Package limit outside validity window.' };
      }

      // Yield briefly to verify async lock serializes concurrent HTTP requests accurately
      await new Promise((r) => setTimeout(r, 15));

      let subtotal = 0;
      let gstTotal = 0;
      let totalQty = 0;
      const orderId = generateId('ord');
      const items: ServerOrderItem[] = [];
      for (const reqItem of input.items) {
        const prod = this.products.get(reqItem.productId);
        if (!prod || !prod.isActive) {
          return { ok: false, status: 400, code: 'PRODUCT_NOT_FOUND', error: 'Product not found.' };
        }
        const unitPrice = roundMoney(prod.unitPriceByCat[acc.pricingCategory]);
        const lineSub = roundMoney(unitPrice * reqItem.quantity);
        const lineGst = roundMoney((lineSub * prod.gstRate) / 100);
        const lineTotal = roundMoney(lineSub + lineGst);
        subtotal = roundMoney(subtotal + lineSub);
        gstTotal = roundMoney(gstTotal + lineGst);
        totalQty += reqItem.quantity;
        items.push({
          id: generateId('oi'),
          orderId,
          productId: prod.id,
          variantId: reqItem.variantId ?? null,
          sku: prod.sku,
          productName: prod.name,
          size: 'Free',
          color: 'Emerald',
          requestedQty: reqItem.quantity,
          approvedQty: 0,
          dispatchedQty: 0,
          unitPriceAmount: unitPrice,
          gstRatePercent: prod.gstRate,
          lineSubtotalAmount: lineSub,
          lineGstAmount: lineGst,
          lineTotalAmount: lineTotal,
        });
      }

      const grandTotal = roundMoney(subtotal + gstTotal);
      if (summary.approvedLimit > 0 && grandTotal > summary.remainingAmount + 0.001) {
        return { ok: false, status: 400, code: 'LIMIT_EXCEEDED', error: `Order exceeds remaining limit.` };
      }
      if (summary.remainingQuantity !== null && totalQty > summary.remainingQuantity) {
        return { ok: false, status: 400, code: 'QTY_LIMIT_EXCEEDED', error: `Order exceeds remaining quantity limit.` };
      }

      this.orderSeq += 1;
      const orderNumber = `REQ-TEST-${String(this.orderSeq).padStart(4, '0')}`;
      const now = new Date().toISOString();
      const order: ServerOrder = {
        id: orderId,
        orderNumber,
        idempotencyKey: input.idempotencyKey ?? null,
        accountId: acc.id,
        packageCategory: acc.packageCategory,
        pricingCategory: acc.pricingCategory,
        status: 'Pending',
        currencyCode: 'INR',
        subtotalAmount: subtotal,
        gstAmount: gstTotal,
        grandTotalAmount: grandTotal,
        reservedAmount: grandTotal,
        reservedQuantity: totalQty,
        dispatchedAmount: 0,
        dispatchedQuantity: 0,
        shippingAddress: input.shippingAddress,
        contactPhone: input.contactPhone,
        customerNotes: input.customerNotes ?? null,
        items,
        createdAt: now,
        updatedAt: now,
      };
      this.orders.set(order.id, order);

      const prev = { ...ent };
      ent.reservedAmount = roundMoney(ent.reservedAmount + grandTotal);
      ent.reservedQuantity += totalQty;
      ent.version += 1;
      ent.updatedAt = now;
      this.pushEvent({
        ent,
        orderId: order.id,
        eventType: 'LIMIT_RESERVED',
        amountInvolved: grandTotal,
        qtyInvolved: totalQty,
        prev,
        next: ent,
        actorId: acc.id,
        actorRole: 'customer',
        referenceId: orderNumber,
        reason: `Reserved for ${orderNumber}`,
      });

      return { ok: true, status: 201, data: structuredClone(order) };
    });
  }

  async listOrders(filter: { accountId?: string }): Promise<ServerOrder[]> {
    return Array.from(this.orders.values())
      .filter((o) => !filter.accountId || o.accountId === filter.accountId)
      .map((o) => structuredClone(o));
  }

  async getOrderById(orderId: string): Promise<ServerOrder | null> {
    const o = this.orders.get(orderId);
    return o ? structuredClone(o) : null;
  }

  async cancelOrderAndReleaseLimit(params: {
    orderId: string;
    actorId: string;
    actorRole: ServerRole;
    reason: string;
  }): Promise<StoreActionResult<ServerOrder>> {
    const existing = this.orders.get(params.orderId);
    if (!existing) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
    return this.withLock(`acc:${existing.accountId}`, async () => {
      const order = this.orders.get(params.orderId)!;
      if (params.actorRole === 'customer' && order.accountId !== params.actorId) {
        return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Cannot cancel another customer order.' };
      }
      if (params.actorRole === 'customer' && order.status !== 'Pending') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Customers can only cancel Pending orders.' };
      }
      if (order.status !== 'Pending' && order.status !== 'Approved') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Order cannot be cancelled.' };
      }
      const ent = this.entitlements.get(order.accountId)!;
      if (order.reservedAmount > 0) {
        const prev = { ...ent };
        ent.reservedAmount = roundMoney(Math.max(0, ent.reservedAmount - order.reservedAmount));
        ent.reservedQuantity = Math.max(0, ent.reservedQuantity - order.reservedQuantity);
        ent.version += 1;
        this.pushEvent({
          ent,
          orderId: order.id,
          eventType: 'LIMIT_RELEASED',
          amountInvolved: order.reservedAmount,
          qtyInvolved: order.reservedQuantity,
          prev,
          next: ent,
          actorId: params.actorId,
          actorRole: params.actorRole === 'admin' ? 'admin' : 'customer',
          referenceId: order.orderNumber,
          reason: params.reason,
        });
      }
      order.status = 'Cancelled';
      order.reservedAmount = 0;
      order.reservedQuantity = 0;
      order.rejectionReason = params.reason;
      order.updatedAt = new Date().toISOString();
      return { ok: true, status: 200, data: structuredClone(order) };
    });
  }

  async approveOrder(params: {
    orderId: string;
    actorId: string;
    items?: Array<{ itemId: string; approvedQty: number }>;
  }): Promise<StoreActionResult<ServerOrder>> {
    const existing = this.orders.get(params.orderId);
    if (!existing) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
    return this.withLock(`acc:${existing.accountId}`, async () => {
      const order = this.orders.get(params.orderId)!;
      if (order.status !== 'Pending') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Only Pending orders can be approved.' };
      }
      let newSub = 0;
      let newGst = 0;
      let newQty = 0;
      for (const it of order.items) {
        const ov = params.items?.find((x) => x.itemId === it.id);
        const aq = ov ? ov.approvedQty : it.requestedQty;
        it.approvedQty = aq;
        it.lineSubtotalAmount = roundMoney(it.unitPriceAmount * aq);
        it.lineGstAmount = roundMoney((it.lineSubtotalAmount * it.gstRatePercent) / 100);
        it.lineTotalAmount = roundMoney(it.lineSubtotalAmount + it.lineGstAmount);
        newSub = roundMoney(newSub + it.lineSubtotalAmount);
        newGst = roundMoney(newGst + it.lineGstAmount);
        newQty += aq;
      }
      const newGrand = roundMoney(newSub + newGst);
      const ent = this.entitlements.get(order.accountId)!;
      const amtDelta = roundMoney(newGrand - order.reservedAmount);
      const prev = { ...ent };
      ent.reservedAmount = roundMoney(Math.max(0, ent.reservedAmount + amtDelta));
      ent.reservedQuantity = Math.max(0, ent.reservedQuantity + (newQty - order.reservedQuantity));
      ent.version += 1;
      order.subtotalAmount = newSub;
      order.gstAmount = newGst;
      order.grandTotalAmount = newGrand;
      order.reservedAmount = newGrand;
      order.reservedQuantity = newQty;
      order.status = 'Approved';
      order.approvedBy = params.actorId;
      order.approvedAt = new Date().toISOString();
      order.orderNumber = order.orderNumber.replace('REQ-', 'ORD-');
      this.pushEvent({
        ent,
        orderId: order.id,
        eventType: 'LIMIT_ADJUSTED',
        amountInvolved: Math.abs(amtDelta),
        qtyInvolved: Math.abs(newQty - prev.reservedQuantity),
        prev,
        next: ent,
        actorId: params.actorId,
        actorRole: 'admin',
        referenceId: order.orderNumber,
        reason: `Approved ${order.orderNumber}`,
      });
      return { ok: true, status: 200, data: structuredClone(order) };
    });
  }

  async rejectOrCloseOrder(params: {
    orderId: string;
    actorId: string;
    reason: string;
  }): Promise<StoreActionResult<ServerOrder>> {
    const existing = this.orders.get(params.orderId);
    if (!existing) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
    return this.withLock(`acc:${existing.accountId}`, async () => {
      const order = this.orders.get(params.orderId)!;
      const isPartialClose = order.status === 'Partially Dispatched';
      if (!isPartialClose && order.status !== 'Pending' && order.status !== 'Approved') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Cannot reject/close order in current status.' };
      }
      const ent = this.entitlements.get(order.accountId)!;
      if (order.reservedAmount > 0) {
        const prev = { ...ent };
        ent.reservedAmount = roundMoney(Math.max(0, ent.reservedAmount - order.reservedAmount));
        ent.reservedQuantity = Math.max(0, ent.reservedQuantity - order.reservedQuantity);
        ent.version += 1;
        this.pushEvent({
          ent,
          orderId: order.id,
          eventType: isPartialClose ? 'LIMIT_REMAINING_CLOSED' : 'LIMIT_RELEASED',
          amountInvolved: order.reservedAmount,
          qtyInvolved: order.reservedQuantity,
          prev,
          next: ent,
          actorId: params.actorId,
          actorRole: 'admin',
          referenceId: order.orderNumber,
          reason: params.reason,
        });
      }
      order.status = isPartialClose ? 'Closed' : 'Rejected';
      order.reservedAmount = 0;
      order.reservedQuantity = 0;
      if (isPartialClose) {
        order.closedReason = params.reason;
        order.closedAt = new Date().toISOString();
      } else {
        order.rejectionReason = params.reason;
      }
      return { ok: true, status: 200, data: structuredClone(order) };
    });
  }

  async dispatchOrder(input: DispatchOrderInput): Promise<StoreActionResult<ServerOrder>> {
    const existing = this.orders.get(input.orderId);
    if (!existing) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Order not found.' };
    return this.withLock(`acc:${existing.accountId}`, async () => {
      const order = this.orders.get(input.orderId)!;
      if (order.status !== 'Approved' && order.status !== 'Partially Dispatched') {
        return { ok: false, status: 400, code: 'INVALID_STATUS', error: `Order in "${order.status}" status cannot be dispatched.` };
      }
      let dispSub = 0;
      let dispGst = 0;
      let dispQty = 0;
      let isFinal = true;
      for (const it of order.items) {
        const target = it.approvedQty > 0 ? it.approvedQty : it.requestedQty;
        const remaining = target - it.dispatchedQty;
        let d = remaining;
        if (input.partialItems && input.partialItems.length > 0) {
          const match = input.partialItems.find(
            (p) => p.productId === it.productId && (!p.variantId || p.variantId === it.variantId)
          );
          d = match ? match.dispatchQuantity : 0;
        }
        if (d < 0 || d > remaining) {
          return { ok: false, status: 400, code: 'INVALID_DISPATCH_QTY', error: 'Invalid dispatch quantity.' };
        }
        it.dispatchedQty += d;
        if (it.dispatchedQty < target) isFinal = false;
        const sub = roundMoney(it.unitPriceAmount * d);
        dispSub = roundMoney(dispSub + sub);
        dispGst = roundMoney(dispGst + roundMoney((sub * it.gstRatePercent) / 100));
        dispQty += d;
      }
      if (dispQty <= 0) {
        return { ok: false, status: 400, code: 'NO_DISPATCH_QTY', error: 'No quantity to dispatch.' };
      }
      const rawAmt = roundMoney(dispSub + dispGst);
      const dispAmt = isFinal ? order.reservedAmount : Math.min(order.reservedAmount, rawAmt);
      const ent = this.entitlements.get(order.accountId)!;
      const prev = { ...ent };
      ent.usedAmount = roundMoney(ent.usedAmount + dispAmt);
      ent.reservedAmount = roundMoney(Math.max(0, ent.reservedAmount - dispAmt));
      ent.usedQuantity += dispQty;
      ent.reservedQuantity = Math.max(0, ent.reservedQuantity - (isFinal ? order.reservedQuantity : dispQty));
      ent.version += 1;

      order.dispatchedAmount = roundMoney(order.dispatchedAmount + dispAmt);
      order.dispatchedQuantity += dispQty;
      order.reservedAmount = isFinal ? 0 : roundMoney(Math.max(0, order.reservedAmount - dispAmt));
      order.reservedQuantity = isFinal ? 0 : Math.max(0, order.reservedQuantity - dispQty);
      order.status = isFinal ? 'Dispatched' : 'Partially Dispatched';
      order.dispatchedAt = new Date().toISOString();

      this.pushEvent({
        ent,
        orderId: order.id,
        eventType: isFinal ? 'LIMIT_DEDUCTED' : 'LIMIT_PARTIAL_DISPATCHED',
        amountInvolved: dispAmt,
        qtyInvolved: dispQty,
        prev,
        next: ent,
        actorId: input.actorId,
        actorRole: 'admin',
        referenceId: order.orderNumber,
        reason: isFinal ? `Dispatched ${order.orderNumber}` : `Partial dispatch ${dispQty} pcs`,
      });
      return { ok: true, status: 200, data: structuredClone(order) };
    });
  }

  async listMatrixTrees() { return []; }
  async ensureMatrixTree() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async getMatrixIntegrityReport() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async getMatrixLevelRuleConfig() { return null; }
  async saveMatrixLevelRuleConfig() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async registerMemberWithPlacement() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async processMemberBatch() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async listBatchJobs() { return []; }
  async postVerifiedPaidPurchase() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async listPurchaseAllocations() { return []; }
  async refundPurchaseAllocation() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async evaluateGpgForMonth() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async evaluatePremiumForEnvironment() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async getMemberIncomeProfile() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
  async listHistoricalBackups() { return []; }
  async createHistoricalBackup() { return { ok: false, status: 501, code: 'NOT_USED_IN_SECURITY_TEST', error: 'Not exercised in this suite.' }; }
}

async function startHttpServer(app: ReturnType<typeof createServerApp>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

function extractCookieValue(setCookie: string | null): string {
  assert.ok(setCookie, 'Expected Set-Cookie header');
  const first = setCookie.split(';')[0];
  return first.trim();
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}] ${name}`);
}

async function main() {
  // --- Server A: Honest unconfigured PostgreSQL state ---
  const unconfiguredApp = createServerApp({
    store: null,
    getHealth: async () => ({
      status: 'unconfigured',
      configured: false,
      message: 'PostgreSQL is not configured.',
    }),
    cookieSecure: false,
  });
  const srvA = await startHttpServer(unconfiguredApp);

  // --- Server B: Test-only transactional store over real HTTP ---
  const store = new TestTransactionalStore();
  const adminPassword = 'Eleva-Admin-Test-Pass!9';
  const custAPassword = 'CustA-Secure-Pass!9';
  const custBPassword = 'CustB-Secure-Pass!9';

  store.products.set('prod-saree', {
    id: 'prod-saree',
    sku: 'SAR-001',
    name: 'Emerald Silk Saree',
    unitPriceByCat: { cat1: 1000, cat2: 950, cat3: 900 },
    gstRate: 12,
    isActive: true,
  });

  const adminAcc: ServerAccount = {
    id: 'acc-admin',
    userNumber: 'ELEVA-ADMIN',
    role: 'admin',
    fullName: 'ELEVA Administrator',
    phone: '9800000000',
    packageCategory: 'F',
    pricingCategory: 'cat3',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt(adminPassword),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.accounts.set(adminAcc.id, adminAcc);

  // Customer A: ₹10,000 approved limit (1 saree = ₹1,000 + 12% GST = ₹1,120)
  const custA: ServerAccount = {
    id: 'acc-cust-a',
    userNumber: 'ET-1001',
    role: 'customer',
    fullName: 'Aarav Boutique',
    phone: '9811111101',
    packageCategory: 'C',
    pricingCategory: 'cat1',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt(custAPassword),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.accounts.set(custA.id, custA);
  await store.configureCustomerLimit({
    accountId: custA.id,
    approvedLimitAmount: 10000,
    maxTotalQuantity: 20,
    actorId: adminAcc.id,
    reason: 'Initial approved package limit',
  });

  // Customer B
  const custB: ServerAccount = {
    id: 'acc-cust-b',
    userNumber: 'ET-1002',
    role: 'customer',
    fullName: 'Maya Silks',
    phone: '9822222202',
    packageCategory: 'B',
    pricingCategory: 'cat2',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt(custBPassword),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.accounts.set(custB.id, custB);
  await store.configureCustomerLimit({
    accountId: custB.id,
    approvedLimitAmount: 20000,
    maxTotalQuantity: 30,
    actorId: adminAcc.id,
    reason: 'Initial approved package limit',
  });

  // Legacy customer with browser SHA-256 hash (MUST be rejected until server password setup)
  const legacyCust: ServerAccount = {
    id: 'acc-legacy',
    userNumber: 'ET-LEG-1',
    role: 'customer',
    fullName: 'Legacy Partner',
    phone: '9833333303',
    packageCategory: 'C',
    pricingCategory: 'cat1',
    paymentVerified: true,
    passwordHash: sha256Hex('old-browser-password'), // Legacy non-scrypt hash!
    legacyMigrationRequired: true,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.accounts.set(legacyCust.id, legacyCust);

  // Unpaid customer (MUST be blocked from password setup & login)
  const unpaidCust: ServerAccount = {
    id: 'acc-unpaid',
    userNumber: 'ET-UNPAID-1',
    role: 'customer',
    fullName: 'Unpaid Partner',
    phone: '9844444404',
    packageCategory: 'C',
    pricingCategory: 'cat1',
    paymentVerified: false,
    passwordHash: null,
    legacyMigrationRequired: false,
    activationCodeHash: await hashActivationCode('ACT12345'),
    activationExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    status: 'pending_activation',
    approvalStatus: 'pending',
    isArchived: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.accounts.set(unpaidCust.id, unpaidCust);

  const authedApp = createServerApp({
    store,
    cookieSecure: false,
    allowedOrigins: ['http://127.0.0.1:3000'],
  });
  const srvB = await startHttpServer(authedApp);

  try {
    // Login helpers
    const loginCustomer = async (userNumber: string, password: string) => {
      const res = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber, password }),
      });
      const json = await res.json();
      assert.equal(res.status, 200, `Expected 200 login for ${userNumber}, got ${res.status}: ${JSON.stringify(json)}`);
      const cookie = extractCookieValue(res.headers.get('set-cookie'));
      assert.ok(res.headers.get('set-cookie')?.includes('HttpOnly'), 'Session cookie must be HttpOnly');
      return { cookie, csrf: json.csrfToken as string, account: json.account };
    };

    const loginAdmin = async () => {
      const res = await fetch(`${srvB.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-ADMIN', password: adminPassword }),
      });
      const json = await res.json();
      assert.equal(res.status, 200);
      const cookie = extractCookieValue(res.headers.get('set-cookie'));
      return { cookie, csrf: json.csrfToken as string };
    };

    const sessionA = await loginCustomer('ET-1001', custAPassword);
    const sessionB = await loginCustomer('ET-1002', custBPassword);
    const adminSession = await loginAdmin();

    let orderAId = '';
    let orderA2Id = '';

    // 0. Honest unconfigured DB mode
    await test('Unconfigured backend honestly reports 503 DATABASE_NOT_CONFIGURED', async () => {
      const h = await fetch(`${srvA.baseUrl}/api/health`);
      const hj = await h.json();
      assert.equal(h.status, 200);
      assert.equal(hj.database.status, 'unconfigured');

      const l = await fetch(`${srvA.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ET-1001', password: 'x' }),
      });
      const lj = await l.json();
      assert.equal(l.status, 503);
      assert.equal(lj.code, 'DATABASE_NOT_CONFIGURED');

      const o = await fetch(`${srvA.baseUrl}/api/orders`);
      assert.equal(o.status, 503);
    });

    // 1. Unauthenticated customer cannot create orders
    await test('1. Unauthenticated customer cannot create orders (401)', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          items: [{ productId: 'prod-saree', quantity: 1 }],
        }),
      });
      assert.equal(res.status, 401);
    });

    // 2. Customer A cannot read Customer B limit or order
    await test('2. Customer A cannot read Customer B limit or order (403)', async () => {
      const lim = await fetch(`${srvB.baseUrl}/api/customers/${custB.id}/limits`, {
        headers: { Cookie: sessionA.cookie },
      });
      assert.equal(lim.status, 403);

      const bOrderRes = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionB.cookie,
          'X-CSRF-Token': sessionB.csrf,
        },
        body: JSON.stringify({
          shippingAddress: '45 Ring Road, Surat',
          contactPhone: '9822222202',
          items: [{ productId: 'prod-saree', quantity: 1 }],
        }),
      });
      assert.equal(bOrderRes.status, 201);
      const bOrder = (await bOrderRes.json()).order;

      const crossRead = await fetch(`${srvB.baseUrl}/api/orders/${bOrder.id}`, {
        headers: { Cookie: sessionA.cookie },
      });
      assert.equal(crossRead.status, 403);
    });

    // 3. Customer cannot modify Approved Limit
    await test('3. Customer cannot modify Approved Limit (403)', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/admin/customers/${custA.id}/limits`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({ approvedLimitAmount: 999999 }),
      });
      assert.equal(res.status, 403);
    });

    // 4. Customer cannot modify Used Amount
    await test('4. Customer cannot modify Used Amount (400/403)', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          usedAmount: 0,
          items: [{ productId: 'prod-saree', quantity: 1 }],
        }),
      });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, 'UNTRUSTED_ORDER_FIELD_REJECTED');
    });

    // 5. Customer cannot clear Reserved Amount
    await test('5. Customer cannot clear Reserved Amount (400/403)', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          reservedAmount: 0,
          items: [{ productId: 'prod-saree', quantity: 1 }],
        }),
      });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, 'UNTRUSTED_ORDER_FIELD_REJECTED');
    });

    // 6. Customer cannot alter payment verification
    await test('6. Customer cannot alter payment verification (403)', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/admin/customers/${unpaidCust.id}/payment-verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({ verified: true, paymentReference: 'FAKE-UTR' }),
      });
      assert.equal(res.status, 403);
    });

    // 7. Customer cannot mark order as dispatched
    await test('7. Customer cannot mark order as dispatched (403)', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/admin/orders/fake-order/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 403);
    });

    // 8. Unauthorized Admin actions blocked
    await test('8. Unauthorized Admin actions blocked (403)', async () => {
      const endpoints = [
        { method: 'POST', url: '/api/admin/orders/x/approve', body: {} },
        { method: 'POST', url: '/api/admin/orders/x/reject', body: { reason: 'x' } },
        { method: 'POST', url: '/api/admin/customers', body: { userNumber: 'ET-999', fullName: 'X', phone: '9999999999', packageCategory: 'C', pricingCategory: 'cat1' } },
        { method: 'POST', url: `/api/admin/customers/${custA.id}/password-reset`, body: {} },
        { method: 'GET', url: '/api/admin/limits/audit' },
      ];
      for (const ep of endpoints) {
        const res = await fetch(`${srvB.baseUrl}${ep.url}`, {
          method: ep.method,
          headers: {
            ...(ep.body ? { 'Content-Type': 'application/json' } : {}),
            Cookie: sessionA.cookie,
            'X-CSRF-Token': sessionA.csrf,
          },
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        assert.equal(res.status, 403, `Expected 403 for ${ep.method} ${ep.url}`);
      }
    });

    // 9. Fake client price, GST, discount, grandTotal rejected
    await test('9. Fake client price, GST, discount, and grandTotal rejected (400)', async () => {
      const tamperedPayloads = [
        { unitPrice: 1 },
        { gstPercent: 0 },
        { grandTotal: 10 },
        { discount: 9999 },
        { approvedLimit: 999999 },
      ];
      for (const extra of tamperedPayloads) {
        const res = await fetch(`${srvB.baseUrl}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: sessionA.cookie,
            'X-CSRF-Token': sessionA.csrf,
          },
          body: JSON.stringify({
            shippingAddress: '123 MG Road, Surat',
            contactPhone: '9811111101',
            ...extra,
            items: [{ productId: 'prod-saree', quantity: 1 }],
          }),
        });
        assert.equal(res.status, 400);
        assert.equal((await res.json()).code, 'UNTRUSTED_ORDER_FIELD_REJECTED');
      }
    });

    // 10. Concurrent orders cannot exceed Remaining Limit
    await test('10. Concurrent orders cannot exceed Remaining Limit (1 wins, 1 blocked)', async () => {
      // Customer A has ₹10,000 limit. 6 sarees = 6 * ₹1,120 = ₹6,720. Two concurrent = ₹13,440 > ₹10,000!
      const makeReq = (key: string) =>
        fetch(`${srvB.baseUrl}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: sessionA.cookie,
            'X-CSRF-Token': sessionA.csrf,
          },
          body: JSON.stringify({
            idempotencyKey: key,
            shippingAddress: '123 MG Road, Surat',
            contactPhone: '9811111101',
            items: [{ productId: 'prod-saree', quantity: 6 }],
          }),
        });
      const [r1, r2] = await Promise.all([makeReq('conc-1'), makeReq('conc-2')]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [201, 400], `Expected exactly one 201 and one 400, got ${statuses}`);
      const j1 = await r1.json();
      const j2 = await r2.json();
      const winner = r1.status === 201 ? j1 : j2;
      orderAId = winner.order.id;
      assert.equal(winner.order.grandTotalAmount, 6720);
      assert.equal(winner.limits.reservedAmount, 6720);
      assert.equal(winner.limits.remainingAmount, 3280);
    });

    // 11. Duplicate order idempotencyKey does not reserve twice
    await test('11. Duplicate idempotencyKey does not reserve twice', async () => {
      const res = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({
          idempotencyKey: 'dup-key-1',
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          items: [{ productId: 'prod-saree', quantity: 2 }], // ₹2,240 (fits in ₹3,280)
        }),
      });
      assert.equal(res.status, 201);
      const first = await res.json();
      orderA2Id = first.order.id;
      assert.equal(first.limits.reservedAmount, 8960);

      const replay = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
        },
        body: JSON.stringify({
          idempotencyKey: 'dup-key-1',
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          items: [{ productId: 'prod-saree', quantity: 2 }],
        }),
      });
      assert.equal(replay.status, 200);
      const replayJson = await replay.json();
      assert.equal(replayJson.idempotentReplay, true);
      assert.equal(replayJson.order.id, orderA2Id);
      assert.equal(replayJson.limits.reservedAmount, 8960);
    });

    // 12. Duplicate dispatch does not deduct twice
    await test('12. Duplicate dispatch does not deduct twice', async () => {
      const appRes = await fetch(`${srvB.baseUrl}/api/admin/orders/${orderA2Id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({}),
      });
      assert.equal(appRes.status, 200);

      const d1 = await fetch(`${srvB.baseUrl}/api/admin/orders/${orderA2Id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({}),
      });
      assert.equal(d1.status, 200);
      assert.equal((await d1.json()).order.status, 'Dispatched');

      const d2 = await fetch(`${srvB.baseUrl}/api/admin/orders/${orderA2Id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({}),
      });
      assert.equal(d2.status, 400);
      assert.equal((await d2.json()).code, 'INVALID_STATUS');

      const lim = await (await fetch(`${srvB.baseUrl}/api/limits/me`, { headers: { Cookie: sessionA.cookie } })).json();
      assert.equal(lim.limits.usedAmount, 2240);
      assert.equal(lim.limits.reservedAmount, 6720);
      assert.equal(lim.limits.remainingAmount, 1040);
    });

    // 13. Cancellation releases only correct reservation (and customer cannot cancel after approve)
    await test('13. Cancellation releases only correct reservation & blocks post-approve customer cancel', async () => {
      // Cancel pending orderAId first? Wait — let's test fresh ₹1,120? No, remaining is ₹1,040!
      // Cancel orderAId (Pending, ₹6,720) -> reserved goes 6720 -> 0, remaining 1040 -> 7760, used stays 2240.
      const cancelRes = await fetch(`${srvB.baseUrl}/api/orders/${orderAId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionA.cookie, 'X-CSRF-Token': sessionA.csrf },
        body: JSON.stringify({ reason: 'Customer changed quantity' }),
      });
      assert.equal(cancelRes.status, 200);
      const lim = await (await fetch(`${srvB.baseUrl}/api/limits/me`, { headers: { Cookie: sessionA.cookie } })).json();
      assert.equal(lim.limits.usedAmount, 2240);
      assert.equal(lim.limits.reservedAmount, 0);
      assert.equal(lim.limits.remainingAmount, 7760);
    });

    // 14. Partial dispatch + formal Close of remainder
    await test('14. Partial dispatch updates balances accurately & Close releases only remaining reservation', async () => {
      // Create 3-saree order (₹3,360), approve, partial dispatch 1 saree (₹1,120), customer cannot cancel, admin closes remainder (₹2,240)
      const createRes = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionA.cookie, 'X-CSRF-Token': sessionA.csrf },
        body: JSON.stringify({
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          items: [{ productId: 'prod-saree', quantity: 3 }],
        }),
      });
      assert.equal(createRes.status, 201);
      const pOrder = (await createRes.json()).order;

      await fetch(`${srvB.baseUrl}/api/admin/orders/${pOrder.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({}),
      });

      // Customer cannot cancel Approved order
      const badCancel = await fetch(`${srvB.baseUrl}/api/orders/${pOrder.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionA.cookie, 'X-CSRF-Token': sessionA.csrf },
        body: JSON.stringify({}),
      });
      assert.equal(badCancel.status, 400);

      // Partial dispatch 1 pc (₹1,120)
      const partRes = await fetch(`${srvB.baseUrl}/api/admin/orders/${pOrder.id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({ partialItems: [{ productId: 'prod-saree', dispatchQuantity: 1 }] }),
      });
      assert.equal(partRes.status, 200);
      assert.equal((await partRes.json()).order.status, 'Partially Dispatched');

      let lim = await (await fetch(`${srvB.baseUrl}/api/limits/me`, { headers: { Cookie: sessionA.cookie } })).json();
      assert.equal(lim.limits.usedAmount, 3360); // 2240 + 1120
      assert.equal(lim.limits.reservedAmount, 2240);
      assert.equal(lim.limits.remainingAmount, 4400);

      // Formally Close remainder
      const closeRes = await fetch(`${srvB.baseUrl}/api/admin/orders/${pOrder.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({ reason: 'Short stock — close remaining 2 pcs' }),
      });
      assert.equal(closeRes.status, 200);
      assert.equal((await closeRes.json()).order.status, 'Closed');

      lim = await (await fetch(`${srvB.baseUrl}/api/limits/me`, { headers: { Cookie: sessionA.cookie } })).json();
      assert.equal(lim.limits.usedAmount, 3360);
      assert.equal(lim.limits.reservedAmount, 0);
      assert.equal(lim.limits.remainingAmount, 6640);
    });

    // 15. Session expiration and revocation
    await test('15. Session expiration and revocation work', async () => {
      const temp = await loginCustomer('ET-1002', custBPassword);
      const out = await fetch(`${srvB.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: temp.cookie, 'X-CSRF-Token': temp.csrf },
      });
      assert.equal(out.status, 200);

      const after = await fetch(`${srvB.baseUrl}/api/auth/session`, { headers: { Cookie: temp.cookie } });
      assert.equal(after.status, 401);

      // Expired session rejected
      const expiredToken = 'expired-token-1234567890-abcdef';
      await store.createSession({
        accountId: custB.id,
        role: 'customer',
        tokenHash: sha256Hex(expiredToken),
        csrfTokenHash: sha256Hex('csrf-exp'),
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      });
      const expRes = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(expRes.status, 401);
    });

    // 16. Invalid / forged session tokens rejected
    await test('16. Invalid/forged session tokens rejected (401)', async () => {
      const r1 = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Authorization: 'Bearer forged-session-token-that-does-not-exist-0000' },
      });
      assert.equal(r1.status, 401);

      const r2 = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Cookie: 'eleva_sid=forged-cookie-value-1234567890123456' },
      });
      assert.equal(r2.status, 401);
    });

    // 17. CSRF protection works (missing token + mismatched Origin)
    await test('17. CSRF protection blocks missing token & mismatched Origin (403)', async () => {
      const noToken = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionA.cookie },
        body: JSON.stringify({
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          items: [{ productId: 'prod-saree', quantity: 1 }],
        }),
      });
      assert.equal(noToken.status, 403);
      assert.equal((await noToken.json()).code, 'CSRF_TOKEN_INVALID');

      const badOrigin = await fetch(`${srvB.baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionA.cookie,
          'X-CSRF-Token': sessionA.csrf,
          Origin: 'https://evil-attacker.example',
        },
        body: JSON.stringify({
          shippingAddress: '123 MG Road, Surat',
          contactPhone: '9811111101',
          items: [{ productId: 'prod-saree', quantity: 1 }],
        }),
      });
      assert.equal(badOrigin.status, 403);
      assert.equal((await badOrigin.json()).code, 'CSRF_ORIGIN_DENIED');
    });

    // 18. Login rate limiting works
    await test('18. Login rate limiting locks after 5 failures (429 + Retry-After)', async () => {
      for (let i = 0; i < 5; i++) {
        const bad = await fetch(`${srvB.baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userNumber: 'ET-1002', password: `wrong-${i}` }),
        });
        assert.equal(bad.status, 401);
      }
      const locked = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ET-1002', password: custBPassword }),
      });
      assert.equal(locked.status, 429);
      assert.ok(Number(locked.headers.get('retry-after')) > 0);
    });

    // 19. Legacy SHA-256 rejected, no self-register / forgot-password, immutable history preserved
    await test('19. Legacy hashes rejected, self-register/forgot-password blocked (404), history preserved', async () => {
      const leg = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ET-LEG-1', password: 'old-browser-password' }),
      });
      assert.equal(leg.status, 403);
      assert.equal((await leg.json()).code, 'LEGACY_REVERIFICATION_REQUIRED');

      const reg = await fetch(`${srvB.baseUrl}/api/auth/register`, { method: 'POST' });
      assert.equal(reg.status, 404);
      const fp = await fetch(`${srvB.baseUrl}/api/auth/forgot-password`, { method: 'POST' });
      assert.equal(fp.status, 404);

      const audit = await (await fetch(`${srvB.baseUrl}/api/admin/limits/audit`, {
        headers: { Cookie: adminSession.cookie },
      })).json();
      assert.ok(audit.events.length >= 6);
      assert.ok(audit.events.some((e: any) => e.eventType === 'LIMIT_RESERVED'));
      assert.ok(audit.events.some((e: any) => e.eventType === 'LIMIT_RELEASED'));
      assert.ok(audit.events.some((e: any) => e.eventType === 'LIMIT_DEDUCTED'));
      assert.ok(audit.events.some((e: any) => e.eventType === 'LIMIT_PARTIAL_DISPATCHED'));
      assert.ok(audit.events.some((e: any) => e.eventType === 'LIMIT_REMAINING_CLOSED'));
    });

    // 20. Unpaid customer blocked from password setup; Admin verification unlocks server password setup & login
    await test('20. Unpaid customer blocked from password setup until Admin verifies payment; migration files valid', async () => {
      const blocked = await fetch(`${srvB.baseUrl}/api/auth/password-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'ET-UNPAID-1',
          fullName: 'Unpaid Partner',
          phone: '9844444404',
          activationCode: 'ACT12345',
          newPassword: 'NewStrongPassword!9',
          confirmPassword: 'NewStrongPassword!9',
        }),
      });
      assert.equal(blocked.status, 403);
      assert.equal((await blocked.json()).code, 'PAYMENT_NOT_VERIFIED');

      // Admin verifies payment
      const verifyRes = await fetch(`${srvB.baseUrl}/api/admin/customers/${unpaidCust.id}/payment-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({ verified: true, paymentReference: 'UTR-REAL-123456' }),
      });
      assert.equal(verifyRes.status, 200);

      // Now password setup succeeds with scrypt
      const okSetup = await fetch(`${srvB.baseUrl}/api/auth/password-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'ET-UNPAID-1',
          fullName: 'Unpaid Partner',
          phone: '9844444404',
          activationCode: 'ACT12345',
          newPassword: 'NewStrongPassword!9',
          confirmPassword: 'NewStrongPassword!9',
        }),
      });
      assert.equal(okSetup.status, 200);
      assert.ok(store.accounts.get(unpaidCust.id)?.passwordHash?.startsWith('$scrypt$'));

      // Check SQL migration files & journal
      const journal = JSON.parse(fs.readFileSync(path.resolve('drizzle/meta/_journal.json'), 'utf8'));
      const tags = journal.entries.map((e: any) => e.tag);
      assert.ok(tags.includes('0004_server_auth_and_package_limits'));
      assert.ok(tags.includes('0005_package_limit_audit_append_only'));

      const mig4 = fs.readFileSync(path.resolve('drizzle/0004_server_auth_and_package_limits.sql'), 'utf8');
      assert.ok(!/DROP\s+TABLE/i.test(mig4), 'Migration 0004 must be non-destructive');
      assert.ok(/ON DELETE restrict/i.test(mig4));
      assert.ok(/chk_ent_within_approved_limit/.test(mig4));

      const mig5 = fs.readFileSync(path.resolve('drizzle/0005_package_limit_audit_append_only.sql'), 'utf8');
      assert.ok(mig5.includes("ERRCODE = '42501'"));
      assert.ok(/REVOKE\s+UPDATE,\s*DELETE,\s*TRUNCATE/i.test(mig5));
    });

    // 21. Admin password reset revokes active customer session immediately
    await test('21. Admin password reset revokes active customer sessions & issues 10-char activation code', async () => {
      const custSession = await loginCustomer('ET-UNPAID-1', 'NewStrongPassword!9');
      const okCheck = await fetch(`${srvB.baseUrl}/api/auth/session`, { headers: { Cookie: custSession.cookie } });
      assert.equal(okCheck.status, 200);

      const resetRes = await fetch(`${srvB.baseUrl}/api/admin/customers/${unpaidCust.id}/password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf },
        body: JSON.stringify({}),
      });
      assert.equal(resetRes.status, 200);
      const resetJson = await resetRes.json();
      assert.match(resetJson.activationCode, /^[A-Z0-9]{10}$/);

      // Previous session MUST be revoked immediately
      const afterReset = await fetch(`${srvB.baseUrl}/api/auth/session`, { headers: { Cookie: custSession.cookie } });
      assert.equal(afterReset.status, 401);
    });

    // 22. PostgresPackageLimitStore atomic inventory + package limit rollback (unit mock PoolClient — NOT real PG)
    await test('22. PostgresPackageLimitStore rolls back entire tx when inventory is insufficient (mock PoolClient)', async () => {
      const txLog: string[] = [];
      let committed = 0;
      let rolledBack = 0;
      let invOnHand = 2;
      let invReserved = 2;

      const makeMockPool = (stockOnHand: number, stockReserved: number) => {
        invOnHand = stockOnHand;
        invReserved = stockReserved;
        const mockClient = {
          async query(sql: string, params: any[] = []) {
            const norm = sql.replace(/\s+/g, ' ').trim();
            txLog.push(norm);
            if (norm === 'BEGIN') return { rows: [] };
            if (norm === 'COMMIT') {
              committed += 1;
              return { rows: [] };
            }
            if (norm === 'ROLLBACK') {
              rolledBack += 1;
              return { rows: [] };
            }
            if (norm.startsWith('SELECT * FROM central_orders WHERE id = $1')) {
              return {
                rows: [
                  {
                    id: 'ord-inv-1',
                    order_number: 'ORD-20261220-0001',
                    account_id: 'acc-1',
                    package_category: 'C',
                    pricing_category: 'cat1',
                    status: 'Approved',
                    currency_code: 'INR',
                    subtotal_amount: '5000.00',
                    gst_amount: '600.00',
                    grand_total_amount: '5600.00',
                    reserved_amount: '5600.00',
                    reserved_quantity: 5,
                    dispatched_amount: '0.00',
                    dispatched_quantity: 0,
                    shipping_address: 'Surat',
                    contact_phone: '9800000001',
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                ],
              };
            }
            if (norm.startsWith('SELECT * FROM central_order_items')) {
              return {
                rows: [
                  {
                    id: 'oi-1',
                    order_id: 'ord-inv-1',
                    product_id: 'prod-1',
                    variant_id: 'var-1',
                    sku: 'SAR-1-M',
                    product_name: 'Saree',
                    size: 'M',
                    color: 'Green',
                    requested_qty: 5,
                    approved_qty: 5,
                    dispatched_qty: 0,
                    unit_price_amount: '1000.00',
                    gst_rate_percent: '12.00',
                    line_subtotal_amount: '5000.00',
                    line_gst_amount: '600.00',
                    line_total_amount: '5600.00',
                  },
                ],
              };
            }
            if (norm.startsWith('SELECT * FROM customer_entitlements')) {
              return {
                rows: [
                  {
                    id: 'acc-1::C',
                    account_id: 'acc-1',
                    package_category: 'C',
                    currency_code: 'INR',
                    approved_limit_amount: '20000.00',
                    used_amount: '0.00',
                    reserved_amount: '5600.00',
                    used_quantity: 0,
                    reserved_quantity: 5,
                    renewal_period: 'none',
                    version: 1,
                    updated_at: new Date().toISOString(),
                  },
                ],
              };
            }
            if (norm.startsWith("SELECT default_store_id FROM company_settings")) {
              return { rows: [{ default_store_id: 'store-main' }] };
            }
            if (norm.startsWith('SELECT id, on_hand_qty, reserved_qty FROM store_inventory')) {
              return { rows: [{ id: 'si-1', on_hand_qty: invOnHand, reserved_qty: invReserved }] };
            }
            if (norm.startsWith('UPDATE store_inventory SET on_hand_qty')) {
              invOnHand = Number(params[1]);
              invReserved = Number(params[2]);
              return { rows: [] };
            }
            if (norm.startsWith('INSERT INTO stock_movements')) {
              // Enforce exact SQL CHECK constraint math: order_dispatch requires onHandDelta < 0 and reservedDelta = onHandDelta
              assert.equal(params[3], 'order_dispatch');
              assert.ok(params[4] < 0);
              assert.equal(params[4], params[5]);
              assert.equal(params[7], params[6] + params[4]);
              assert.equal(params[9], params[8] + params[5]);
              assert.ok(params[7] >= 0 && params[9] >= 0 && params[9] <= params[7]);
              return { rows: [] };
            }
            return { rows: [] };
          },
          release() {},
        };
        return { connect: async () => mockClient, query: mockClient.query } as any;
      };

      // Case 22a: Insufficient stock -> ROLLBACK, zero package limit mutation, zero COMMIT
      const pgShort = new PostgresPackageLimitStore(makeMockPool(2, 2));
      const failRes = await pgShort.dispatchOrder({ orderId: 'ord-inv-1', actorId: 'admin-1' });
      assert.equal(failRes.ok, false);
      assert.equal(failRes.code, 'INSUFFICIENT_STOCK');
      assert.equal(committed, 0);
      assert.equal(rolledBack, 1);
      assert.ok(!txLog.some((q) => q.startsWith('UPDATE customer_entitlements')));

      // Case 22b: Sufficient stock -> COMMIT, stock_movements math valid, on_hand 10->5, reserved 5->0
      txLog.length = 0;
      committed = 0;
      rolledBack = 0;
      const pgOk = new PostgresPackageLimitStore(makeMockPool(10, 5));
      const okRes = await pgOk.dispatchOrder({ orderId: 'ord-inv-1', actorId: 'admin-1' });
      assert.equal(okRes.ok, true);
      assert.equal(committed, 1);
      assert.equal(rolledBack, 0);
      assert.equal(invOnHand, 5);
      assert.equal(invReserved, 0);
      assert.ok(txLog.some((q) => q.startsWith('INSERT INTO stock_movements')));
      assert.ok(txLog.some((q) => q.startsWith('UPDATE customer_entitlements')));
      assert.ok(txLog.some((q) => q.startsWith('INSERT INTO package_limit_events')));
    });

    // 23. Safe async error handler hides internal stack/SQL details
    await test('23. Unhandled async store error returns safe 500 INTERNAL_ERROR without leaking details', async () => {
      const brokenStore = Object.assign(Object.create(Object.getPrototypeOf(store)), store, {
        findAccountByIdentifier: async () => {
          throw new Error('relation "secret_internal_table" password=supersecret');
        },
      });
      const errApp = createServerApp({ store: brokenStore, cookieSecure: false });
      const srvErr = await startHttpServer(errApp);
      try {
        const res = await fetch(`${srvErr.baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userNumber: 'ET-1001', password: 'any' }),
        });
        assert.equal(res.status, 500);
        const json = await res.json();
        assert.equal(json.code, 'INTERNAL_ERROR');
        assert.ok(!JSON.stringify(json).includes('secret_internal_table'));
        assert.ok(!JSON.stringify(json).includes('supersecret'));
      } finally {
        await new Promise<void>((resolve) => srvErr.server.close(() => resolve()));
      }
    });

    // 24. Admin-created Employee Temporary Password full lifecycle (all 13 scenarios)
    await test('24. Employee temp-password lifecycle: create, dup block, forced change, block API, change, invalidate old, reset, deactivate', async () => {
      const adminJar = { cookie: '', csrf: '' };
      const adminLogin = await fetch(`${srvB.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-ADMIN', password: adminPassword }),
      });
      assert.equal(adminLogin.status, 200);
      adminJar.cookie = (adminLogin.headers.get('set-cookie') || '').split(';')[0];
      adminJar.csrf = (await adminLogin.json()).csrfToken;

      const adminReq = (path: string, method = 'GET', body?: any) =>
        fetch(`${srvB.baseUrl}${path}`, {
          method,
          headers: {
            Cookie: adminJar.cookie,
            'X-CSRF-Token': adminJar.csrf,
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });

      // (1) & (3) Admin creates employee and receives one-time credentials
      const createRes = await adminReq('/api/admin/employees', 'POST', {
        fullName: 'Rajesh Sharma',
        phone: '9876543210',
        employeeRole: 'Warehouse Manager',
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.ok(created.employeeId.startsWith('EMP-'));
      assert.equal(created.username, 'rajesh.sharma');
      assert.ok(created.temporaryPassword.length >= 10);
      assert.equal(created.account.mustChangePassword, true);
      assert.equal(created.account.status, 'active_pending_password_change');
      assert.equal(created.account.passwordHash, undefined);

      // (2) Duplicate employee creation prevented
      const dupRes = await adminReq('/api/admin/employees', 'POST', {
        fullName: 'Rajesh Sharma',
        phone: '9876543210',
        employeeRole: 'Warehouse Manager',
      });
      assert.equal(dupRes.status, 409);

      // List never exposes passwordHash or temporaryPassword
      const listRes = await adminReq('/api/admin/employees?search=rajesh');
      assert.equal(listRes.status, 200);
      const listJson = await listRes.json();
      assert.equal(listJson.employees.length, 1);
      assert.ok(!JSON.stringify(listJson).includes(created.temporaryPassword));
      assert.ok(!JSON.stringify(listJson).includes('passwordHash'));

      // (4) & (5) Employee logs in with temporary password -> mustChangePassword = true
      const empLogin = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: created.username, password: created.temporaryPassword }),
      });
      assert.equal(empLogin.status, 200);
      const empCookie = (empLogin.headers.get('set-cookie') || '').split(';')[0];
      const empLoginData = await empLogin.json();
      assert.equal(empLoginData.mustChangePassword, true);
      const empCsrf = empLoginData.csrfToken;

      // (6) Server blocks protected dashboard/API routes until password is changed
      const blockedRes = await fetch(`${srvB.baseUrl}/api/orders`, {
        headers: { Cookie: empCookie },
      });
      assert.equal(blockedRes.status, 403);
      assert.equal((await blockedRes.json()).code, 'PASSWORD_CHANGE_REQUIRED');

      // Cannot reuse temporary password
      const reuseRes = await fetch(`${srvB.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { Cookie: empCookie, 'X-CSRF-Token': empCsrf, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: created.temporaryPassword,
          newPassword: created.temporaryPassword,
          confirmPassword: created.temporaryPassword,
        }),
      });
      assert.equal(reuseRes.status, 400);

      // (7) Employee successfully changes password
      const newPass = 'ElevaNewPass#2026';
      const changeRes = await fetch(`${srvB.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { Cookie: empCookie, 'X-CSRF-Token': empCsrf, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: created.temporaryPassword,
          newPassword: newPass,
          confirmPassword: newPass,
        }),
      });
      assert.equal(changeRes.status, 200);
      const changeData = await changeRes.json();
      assert.equal(
        changeData.message,
        'Your password has been updated successfully. Welcome to Eleva Textile!'
      );
      assert.equal(changeData.mustChangePassword, false);
      assert.equal(changeData.account.status, 'active');

      // (8) Old temporary password becomes invalid
      const oldLogin = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: created.employeeId, password: created.temporaryPassword }),
      });
      assert.equal(oldLogin.status, 401);

      // (9) Employee can log in with new password (using Employee ID)
      const newLogin = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: created.employeeId, password: newPass }),
      });
      assert.equal(newLogin.status, 200);
      const newEmpCookie = (newLogin.headers.get('set-cookie') || '').split(';')[0];
      const newLoginData = await newLogin.json();
      assert.equal(newLoginData.mustChangePassword, false);

      // Employee MUST NOT gain Admin access
      const empAdminAttempt = await fetch(`${srvB.baseUrl}/api/admin/employees`, {
        headers: { Cookie: newEmpCookie },
      });
      assert.equal(empAdminAttempt.status, 403);

      // (10) Admin resets employee password -> new temp issued, old session & password invalidated
      const resetRes = await adminReq(`/api/admin/employees/${created.account.id}/reset-password`, 'POST', {});
      assert.equal(resetRes.status, 200);
      const resetData = await resetRes.json();
      assert.ok(resetData.temporaryPassword && resetData.temporaryPassword !== newPass);
      assert.equal(resetData.account.mustChangePassword, true);

      const oldSessAfterReset = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Cookie: newEmpCookie },
      });
      assert.equal(oldSessAfterReset.status, 401);

      const oldPwdAfterReset = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: created.username, password: newPass }),
      });
      assert.equal(oldPwdAfterReset.status, 401);

      // (11) Deactivated employee cannot log in
      const deactRes = await adminReq(`/api/admin/employees/${created.account.id}/status`, 'PATCH', {
        active: false,
      });
      assert.equal(deactRes.status, 200);
      assert.equal((await deactRes.json()).account.status, 'inactive');

      const deactLogin = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: created.username, password: resetData.temporaryPassword }),
      });
      assert.equal(deactLogin.status, 403);
    });

    // 25. Phase 1 Idempotent Env Admin Bootstrap (no pre-existing Admin row)
    await test('25. Env Admin bootstrap: creates Admin on first login, preserves existing hash, blocks conflicts, session/logout/RBAC', async () => {
      const bootStore = new TestTransactionalStore();
      const envAdminId = 'BOOT-ADMIN-01';
      const envAdminSecret = 'BootAdmin!Test#2026';

      const bootApp = createServerApp({
        store: bootStore,
        cookieSecure: false,
        adminUserNumber: envAdminId,
        adminPassword: envAdminSecret,
        getHealth: async () => ({ status: 'ok', configured: true, message: 'Test store ok' }),
      });
      const bootServer = http.createServer(bootApp);
      await new Promise<void>((resolve) => bootServer.listen(0, '127.0.0.1', () => resolve()));
      const addr = bootServer.address();
      const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

      try {
        // Health reports ok + adminEnvConfigured true
        const hRes = await fetch(`${baseUrl}/api/health`);
        assert.equal(hRes.status, 200);
        const hJson = await hRes.json();
        assert.equal(hJson.database.status, 'ok');
        assert.equal(hJson.adminEnvConfigured, true);

        // Wrong password rejected even when no Admin row exists
        const badRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userNumber: envAdminId, password: 'WrongPassword123' }),
        });
        assert.equal(badRes.status, 401);
        assert.equal(bootStore.accounts.size, 0);

        // Valid env login succeeds WITHOUT any pre-existing Admin row in DB
        const firstLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userNumber: envAdminId.toLowerCase(), password: envAdminSecret }),
        });
        assert.equal(firstLogin.status, 200);
        const firstCookie = extractCookieValue(firstLogin.headers.get('set-cookie'));
        assert.ok(firstLogin.headers.get('set-cookie')?.includes('HttpOnly'));
        const firstJson = await firstLogin.json();
        assert.equal(firstJson.account.role, 'admin');
        assert.equal(firstJson.account.userNumber, envAdminId);
        assert.equal(firstJson.account.status, 'active');
        assert.equal(firstJson.account.mustChangePassword, false);
        assert.equal(firstJson.account.passwordHash, undefined);
        assert.equal(bootStore.accounts.size, 1);
        const createdAcc = [...bootStore.accounts.values()][0];
        assert.ok(createdAcc.passwordHash?.startsWith('$scrypt$'));
        const originalHash = createdAcc.passwordHash;
        const originalId = createdAcc.id;

        // Session check works
        const sessRes = await fetch(`${baseUrl}/api/auth/session`, {
          headers: { Cookie: firstCookie },
        });
        assert.equal(sessRes.status, 200);
        const sessJson = await sessRes.json();
        assert.equal(sessJson.account.id, originalId);
        assert.equal(sessJson.account.role, 'admin');

        // Admin-protected route succeeds for bootstrapped Admin
        const adminRouteRes = await fetch(`${baseUrl}/api/admin/employees`, {
          headers: { Cookie: firstCookie },
        });
        assert.equal(adminRouteRes.status, 200);

        // Second login is idempotent (same ID, same passwordHash untouched, no duplicate row)
        const secondLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userNumber: envAdminId, password: envAdminSecret }),
        });
        assert.equal(secondLogin.status, 200);
        assert.equal(bootStore.accounts.size, 1);
        assert.equal(bootStore.accounts.get(originalId)?.passwordHash, originalHash);

        // Ensure direct bootstrap call also preserves existing active Admin password hash
        const newHashAttempt = await hashPasswordScrypt('DifferentPass!99');
        const idempRes = await bootStore.ensureBootstrapAdmin({
          userNumber: envAdminId,
          passwordHash: newHashAttempt,
        });
        assert.equal(idempRes.ok, true);
        assert.equal(idempRes.data?.action, 'unchanged');
        assert.equal(bootStore.accounts.get(originalId)?.passwordHash, originalHash);

        // Logout revokes session and clears cookie
        const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
          method: 'POST',
          headers: { Cookie: firstCookie, 'X-CSRF-Token': firstJson.csrfToken },
        });
        assert.equal(logoutRes.status, 200);
        assert.ok(logoutRes.headers.get('set-cookie')?.includes('Max-Age=0'));

        const afterLogout = await fetch(`${baseUrl}/api/auth/session`, {
          headers: { Cookie: firstCookie },
        });
        assert.equal(afterLogout.status, 401);

        // Unauthenticated call to Admin endpoint blocked (401)
        const unauthAdmin = await fetch(`${baseUrl}/api/admin/employees`);
        assert.equal(unauthAdmin.status, 401);

        // Conflict protection: existing customer owning ADMIN_USER_NUMBER must NOT be escalated
        const conflictStore = new TestTransactionalStore();
        conflictStore.accounts.set('cust-conflict', {
          id: 'cust-conflict',
          userNumber: envAdminId,
          role: 'customer',
          fullName: 'Existing Customer',
          phone: '9999999999',
          packageCategory: 'C',
          pricingCategory: 'cat1',
          paymentVerified: true,
          passwordHash: await hashPasswordScrypt('CustomerPass!12'),
          legacyMigrationRequired: false,
          status: 'active',
          approvalStatus: 'approved',
          isArchived: false,
          mustChangePassword: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        const conflictApp = createServerApp({
          store: conflictStore,
          cookieSecure: false,
          adminUserNumber: envAdminId,
          adminPassword: envAdminSecret,
        });
        const conflictSrv = http.createServer(conflictApp);
        await new Promise<void>((resolve) => conflictSrv.listen(0, '127.0.0.1', () => resolve()));
        const cAddr = conflictSrv.address();
        const cUrl = `http://127.0.0.1:${typeof cAddr === 'object' && cAddr ? cAddr.port : 0}`;
        try {
          const escRes = await fetch(`${cUrl}/api/auth/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userNumber: envAdminId, password: envAdminSecret }),
          });
          assert.equal(escRes.status, 401);
          assert.equal(conflictStore.accounts.get('cust-conflict')?.role, 'customer');
        } finally {
          await new Promise<void>((resolve) => conflictSrv.close(() => resolve()));
        }

        // Short env password (<8 chars) fails safely without creating account
        const shortStore = new TestTransactionalStore();
        const shortApp = createServerApp({
          store: shortStore,
          cookieSecure: false,
          adminUserNumber: envAdminId,
          adminPassword: 'short',
        });
        const shortSrv = http.createServer(shortApp);
        await new Promise<void>((resolve) => shortSrv.listen(0, '127.0.0.1', () => resolve()));
        const sAddr = shortSrv.address();
        const sUrl = `http://127.0.0.1:${typeof sAddr === 'object' && sAddr ? sAddr.port : 0}`;
        try {
          const sh = await (await fetch(`${sUrl}/api/health`)).json();
          assert.equal(sh.adminEnvConfigured, false);
          const sRes = await fetch(`${sUrl}/api/auth/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userNumber: envAdminId, password: 'short' }),
          });
          assert.equal(sRes.status, 503);
          assert.equal((await sRes.json()).code, 'ADMIN_ENV_MISCONFIGURED');
          assert.equal(shortStore.accounts.size, 0);
        } finally {
          await new Promise<void>((resolve) => shortSrv.close(() => resolve()));
        }

        // Placeholder env values (MY_*) ignored cleanly
        const phApp = createServerApp({
          store: new TestTransactionalStore(),
          cookieSecure: false,
          adminUserNumber: 'MY_ADMIN_USER_NUMBER',
          adminPassword: 'MY_ADMIN_PASSWORD',
        });
        const phSrv = http.createServer(phApp);
        await new Promise<void>((resolve) => phSrv.listen(0, '127.0.0.1', () => resolve()));
        const pAddr = phSrv.address();
        const pUrl = `http://127.0.0.1:${typeof pAddr === 'object' && pAddr ? pAddr.port : 0}`;
        try {
          const ph = await (await fetch(`${pUrl}/api/health`)).json();
          assert.equal(ph.adminEnvConfigured, false);
        } finally {
          await new Promise<void>((resolve) => phSrv.close(() => resolve()));
        }
      } finally {
        await new Promise<void>((resolve) => bootServer.close(() => resolve()));
      }
    });

    // 26. Full Admin-to-Customer Workflow: create -> temp pwd -> forced change -> dashboard -> RBAC -> logout -> re-login -> reset
    await test('26. Complete Admin-to-Customer lifecycle via Customer ID & one-time temporary password', async () => {
      // Admin logs in
      const admLoginRes = await fetch(`${srvB.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-ADMIN', password: adminPassword }),
      });
      assert.equal(admLoginRes.status, 200);
      const admCookie = extractCookieValue(admLoginRes.headers.get('set-cookie'));
      const admCsrf = (await admLoginRes.json()).csrfToken as string;
      const admReq = (urlPath: string, method = 'GET', body?: unknown) =>
        fetch(`${srvB.baseUrl}${urlPath}`, {
          method,
          headers: {
            Cookie: admCookie,
            'X-CSRF-Token': admCsrf,
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });

      // Attempt to overwrite existing Admin account via issue-credentials -> must fail 409 ROLE_CONFLICT
      const overwriteAdminRes = await admReq('/api/admin/customers/issue-credentials', 'POST', {
        userNumber: 'ELEVA-ADMIN',
        fullName: 'Malicious',
        phone: '9999999999',
        packageCategory: 'C',
        paymentVerified: true,
      });
      assert.equal(overwriteAdminRes.status, 409);

      // Admin creates customer account with paymentVerified -> receives Customer ID + one-time temp password
      const createRes = await admReq('/api/admin/customers/issue-credentials', 'POST', {
        userNumber: 'ELV-C-9901',
        fullName: 'Ananya Verma',
        businessName: 'Verma Textiles',
        phone: '9811223344',
        packageCategory: 'C',
        pricingCategory: 'cat1',
        paymentVerified: true,
        expiresInHours: 48,
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.equal(created.userNumber, 'ELV-C-9901');
      assert.ok(created.temporaryPassword.length >= 10);
      assert.equal(created.account.role, 'customer');
      assert.equal(created.account.status, 'active_pending_password_change');
      assert.equal(created.account.mustChangePassword, true);
      assert.equal(created.account.passwordHash, undefined);
      assert.equal(created.shownOnce, true);

      // Customer logs in with Customer ID + one-time temp password
      const firstCustLogin = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'ELV-C-9901', password: created.temporaryPassword }),
      });
      assert.equal(firstCustLogin.status, 200);
      const custCookie1 = extractCookieValue(firstCustLogin.headers.get('set-cookie'));
      const firstCustJson = await firstCustLogin.json();
      assert.equal(firstCustJson.mustChangePassword, true);
      assert.equal(firstCustJson.account.role, 'customer');
      const custCsrf1 = firstCustJson.csrfToken as string;

      // Dashboard/orders blocked until personal password is set
      const blockedOrders = await fetch(`${srvB.baseUrl}/api/orders`, {
        headers: { Cookie: custCookie1 },
      });
      assert.equal(blockedOrders.status, 403);
      assert.equal((await blockedOrders.json()).code, 'PASSWORD_CHANGE_REQUIRED');

      // Reusing temp password as new password rejected (400)
      const reuseRes = await fetch(`${srvB.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          Cookie: custCookie1,
          'X-CSRF-Token': custCsrf1,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: created.temporaryPassword,
          newPassword: created.temporaryPassword,
          confirmPassword: created.temporaryPassword,
        }),
      });
      assert.equal(reuseRes.status, 400);

      // Customer sets their own permanent password (min 8 chars)
      const permanentPwd = 'Ananya!Personal#2026';
      const changeRes = await fetch(`${srvB.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          Cookie: custCookie1,
          'X-CSRF-Token': custCsrf1,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: created.temporaryPassword,
          newPassword: permanentPwd,
          confirmPassword: permanentPwd,
        }),
      });
      assert.equal(changeRes.status, 200);
      const custCookie2 = extractCookieValue(changeRes.headers.get('set-cookie'));
      const changeJson = await changeRes.json();
      assert.equal(changeJson.mustChangePassword, false);
      assert.equal(changeJson.account.status, 'active');

      // Old temp password no longer works (401)
      const oldTempAttempt = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'ELV-C-9901', password: created.temporaryPassword }),
      });
      assert.equal(oldTempAttempt.status, 401);

      // Customer can now open User Dashboard session & orders, but NOT Admin routes
      const sessRes = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Cookie: custCookie2 },
      });
      assert.equal(sessRes.status, 200);
      assert.equal((await sessRes.json()).account.role, 'customer');
      const ordersRes = await fetch(`${srvB.baseUrl}/api/orders`, {
        headers: { Cookie: custCookie2 },
      });
      assert.equal(ordersRes.status, 200);
      const adminBlock = await fetch(`${srvB.baseUrl}/api/admin/employees`, {
        headers: { Cookie: custCookie2 },
      });
      assert.equal(adminBlock.status, 403);

      // Logout revokes session
      const logoutRes = await fetch(`${srvB.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: custCookie2, 'X-CSRF-Token': changeJson.csrfToken },
      });
      assert.equal(logoutRes.status, 200);
      const afterLogout = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Cookie: custCookie2 },
      });
      assert.equal(afterLogout.status, 401);

      // Login again with Customer ID + permanent password
      const reloginRes = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'ELV-C-9901', password: permanentPwd }),
      });
      assert.equal(reloginRes.status, 200);
      const reloginCookie = extractCookieValue(reloginRes.headers.get('set-cookie'));
      const reloginJson = await reloginRes.json();
      assert.equal(reloginJson.mustChangePassword, false);
      assert.equal(reloginJson.account.role, 'customer');

      // Admin resets customer temp password -> old session revoked, old password rejected, new temp requires change
      const resetRes = await admReq(`/api/admin/customers/${created.account.id}/reset-temp-password`, 'POST', {
        expiresInHours: 48,
      });
      assert.equal(resetRes.status, 200);
      const resetJson = await resetRes.json();
      assert.ok(resetJson.temporaryPassword && resetJson.temporaryPassword !== permanentPwd);
      const oldSessAfterReset = await fetch(`${srvB.baseUrl}/api/auth/session`, {
        headers: { Cookie: reloginCookie },
      });
      assert.equal(oldSessAfterReset.status, 401);
      const oldPwdAfterReset = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'ELV-C-9901', password: permanentPwd }),
      });
      assert.equal(oldPwdAfterReset.status, 401);
      const newTempLogin = await fetch(`${srvB.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'ELV-C-9901', password: resetJson.temporaryPassword }),
      });
      assert.equal(newTempLogin.status, 200);
      assert.equal((await newTempLogin.json()).mustChangePassword, true);
    });

    console.log(`\nALL ${passed} SERVER SECURITY TESTS PASSED`);
  } finally {
    await new Promise<void>((resolve) => srvA.server.close(() => resolve()));
    await new Promise<void>((resolve) => srvB.server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error('SERVER SECURITY TEST FAILED:', err);
  process.exit(1);
});
