/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Automated HTTP Test Suite for Admin/Customer Auth Separation &
 * Admin-Issued User ID + One-Time Temporary Password Lifecycle.
 *
 * Runs against the real Express createServerApp over local HTTP.
 * Zero real PostgreSQL credentials required; live PG verification is
 * reported separately as blocked until DATABASE_URL is configured.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { createServerApp } from '../src/server/app.ts';
import {
  generateId,
  hashPasswordScrypt,
  sha256Hex,
} from '../src/server/crypto.ts';
import {
  sanitizeAccount,
  type AuthoritativeBackendStore,
  type PackageCategory,
  type PricingCategory,
  type RateLimitCheckResult,
  type SafeAccountProfile,
  type ServerAccount,
  type ServerSession,
  type StoreActionResult,
} from '../src/server/storeTypes.ts';

class AuthTestMemoryStore {
  public readonly backendKind = 'test_memory' as const;
  public accounts = new Map<string, ServerAccount>();
  public sessions = new Map<string, ServerSession>();
  public rateLimits = new Map<string, { count: number; windowStart: number; lockedUntil: number | null }>();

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
      tempPasswordExpiresAt: null,
      tempPasswordUsedAt: null,
      createdBy: params.actorId,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(acc.id, acc);
    return { ok: true, status: 201, data: sanitizeAccount(acc) };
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
    const now = new Date().toISOString();
    let target = params.accountId ? this.accounts.get(params.accountId) : undefined;
    if (!target && params.userNumber) {
      const found = await this.findAccountByUserNumber(params.userNumber);
      if (found) target = this.accounts.get(found.id);
    }

    if (target) {
      if (target.role !== 'customer' || target.isArchived) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
      }
      if (!params.accountId) {
        return {
          ok: false,
          status: 409,
          code: 'DUPLICATE_USER_NUMBER',
          error: `User ID "${params.userNumber?.trim().toUpperCase()}" is already assigned to another member.`,
        };
      }
      target.paymentVerified = true;
      target.paymentVerifiedAt = target.paymentVerifiedAt ?? now;
      target.paymentVerifiedBy = params.actorId;
      if (params.paymentReference) target.paymentReference = params.paymentReference;
      target.passwordHash = params.tempPasswordHash;
      target.legacyMigrationRequired = false;
      target.mustChangePassword = true;
      target.tempPasswordExpiresAt = params.tempPasswordExpiresAt;
      target.tempPasswordUsedAt = null;
      target.status = 'active_pending_password_change';
      target.approvalStatus = 'approved';
      target.updatedAt = now;
      await this.revokeAllSessionsForAccount(target.id);
      return { ok: true, status: 200, data: sanitizeAccount(target) };
    }

    if (!params.fullName || !params.phone || !params.packageCategory) {
      return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Missing required customer fields.' };
    }
    const assignedUserNumber = (params.userNumber || `ELV-${Math.floor(100000 + Math.random() * 899999)}`).trim().toUpperCase();
    const acc: ServerAccount = {
      id: generateId('acc'),
      userNumber: assignedUserNumber,
      role: 'customer',
      fullName: params.fullName.trim(),
      businessName: params.businessName ?? null,
      phone: params.phone.trim(),
      email: params.email ?? null,
      packageCategory: params.packageCategory,
      pricingCategory: params.pricingCategory ?? 'cat1',
      treeLineHeadCode: params.treeLineHeadCode ?? null,
      treeLineAlphabet: params.treeLineAlphabet ?? null,
      paymentVerified: true,
      paymentVerifiedAt: now,
      paymentVerifiedBy: params.actorId,
      paymentReference: params.paymentReference ?? null,
      passwordHash: params.tempPasswordHash,
      legacyMigrationRequired: false,
      activationCodeHash: null,
      activationExpiresAt: null,
      status: 'active_pending_password_change',
      approvalStatus: 'approved',
      isArchived: false,
      mustChangePassword: true,
      tempPasswordExpiresAt: params.tempPasswordExpiresAt,
      tempPasswordUsedAt: null,
      createdBy: params.actorId,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(acc.id, acc);
    return { ok: true, status: 201, data: sanitizeAccount(acc) };
  }

  async resetCustomerTempPassword(params: {
    accountId: string;
    tempPasswordHash: string;
    tempPasswordExpiresAt: string;
    actorId: string;
  }): Promise<StoreActionResult<SafeAccountProfile>> {
    const acc = this.accounts.get(params.accountId);
    if (!acc || acc.role !== 'customer' || acc.isArchived) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
    }
    if (!acc.paymentVerified) {
      return { ok: false, status: 403, code: 'PAYMENT_NOT_VERIFIED', error: 'Verify full payment before issuing a temporary password.' };
    }
    acc.passwordHash = params.tempPasswordHash;
    acc.mustChangePassword = true;
    acc.tempPasswordExpiresAt = params.tempPasswordExpiresAt;
    acc.tempPasswordUsedAt = null;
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
    if (!acc || acc.role !== 'customer' || acc.isArchived) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Customer account not found.' };
    }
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
    const now = new Date().toISOString();
    acc.passwordHash = params.newPasswordHash;
    acc.mustChangePassword = false;
    acc.tempPasswordUsedAt = now;
    acc.tempPasswordExpiresAt = null;
    acc.status = 'active';
    acc.approvalStatus = 'approved';
    acc.updatedAt = now;
    await this.revokeAllSessionsForAccount(acc.id);
    return { ok: true, status: 200, data: sanitizeAccount(acc) };
  }

  async createSession(params: {
    accountId: string;
    role: 'customer' | 'admin' | 'employee';
    tokenHash: string;
    csrfTokenHash: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: string;
  }): Promise<ServerSession> {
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
      lastSeenAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(session.tokenHash, session);
    return session;
  }

  async findActiveSessionByTokenHash(tokenHash: string): Promise<{ session: ServerSession; account: ServerAccount } | null> {
    const s = this.sessions.get(tokenHash);
    if (!s || s.revokedAt || Date.now() > Date.parse(s.expiresAt)) return null;
    const acc = this.accounts.get(s.accountId);
    if (!acc || acc.isArchived) return null;
    if (acc.status === 'suspended' || acc.status === 'inactive') return null;
    s.lastSeenAt = new Date().toISOString();
    return { session: { ...s }, account: { ...acc } };
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    const s = this.sessions.get(tokenHash);
    if (s) s.revokedAt = new Date().toISOString();
  }

  async revokeAllSessionsForAccount(accountId: string): Promise<void> {
    const now = new Date().toISOString();
    for (const s of this.sessions.values()) {
      if (s.accountId === accountId && !s.revokedAt) s.revokedAt = now;
    }
  }

  async checkRateLimit(bucketKey: string, _max: number, windowMs: number): Promise<RateLimitCheckResult> {
    const b = this.rateLimits.get(bucketKey);
    if (!b) return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 };
    if (b.lockedUntil && Date.now() < b.lockedUntil) {
      return { allowed: false, retryAfterSeconds: Math.ceil((b.lockedUntil - Date.now()) / 1000), attemptCount: b.count };
    }
    if (Date.now() - b.windowStart > windowMs) {
      this.rateLimits.delete(bucketKey);
      return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 };
    }
    return { allowed: true, retryAfterSeconds: 0, attemptCount: b.count };
  }

  async recordRateLimitFailure(bucketKey: string, max: number, windowMs: number, lockMs: number): Promise<RateLimitCheckResult> {
    const now = Date.now();
    let b = this.rateLimits.get(bucketKey);
    if (!b || now - b.windowStart > windowMs) {
      b = { count: 0, windowStart: now, lockedUntil: null };
    }
    b.count += 1;
    if (b.count >= max) b.lockedUntil = now + lockMs;
    this.rateLimits.set(bucketKey, b);
    return {
      allowed: !b.lockedUntil || now >= b.lockedUntil,
      retryAfterSeconds: b.lockedUntil ? Math.ceil((b.lockedUntil - now) / 1000) : 0,
      attemptCount: b.count,
    };
  }

  async clearRateLimit(bucketKey: string): Promise<void> {
    this.rateLimits.delete(bucketKey);
  }

  async getEntitlementForAccount() {
    return null;
  }

  async listLimitEvents() {
    return [];
  }

  async listOrders() {
    return [];
  }
}

function asStore(raw: AuthTestMemoryStore): AuthoritativeBackendStore {
  return new Proxy(raw as unknown as AuthoritativeBackendStore, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      return () => {
        throw new Error(`Unexpected store method in auth test: ${String(prop)}`);
      };
    },
  });
}

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

async function run() {
  const rawStore = new AuthTestMemoryStore();
  const now = new Date().toISOString();

  // Seed Admin
  const adminAccount: ServerAccount = {
    id: 'acc_admin_test',
    userNumber: 'ADMIN-001',
    role: 'admin',
    fullName: 'Eleva Administrator',
    phone: '9000000001',
    packageCategory: 'C',
    pricingCategory: 'cat1',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt('ElevaAdmin!2026'),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: now,
    updatedAt: now,
  };
  rawStore.accounts.set(adminAccount.id, adminAccount);

  // Seed Unverified Payment Customer
  const unpaidAccount: ServerAccount = {
    id: 'acc_unpaid_test',
    userNumber: 'ELV-UNPAID',
    role: 'customer',
    fullName: 'Unpaid Customer',
    phone: '9000000099',
    packageCategory: 'B',
    pricingCategory: 'cat2',
    paymentVerified: false,
    passwordHash: await hashPasswordScrypt('UnpaidTemp!2026'),
    legacyMigrationRequired: false,
    status: 'active_pending_password_change',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: true,
    createdAt: now,
    updatedAt: now,
  };
  rawStore.accounts.set(unpaidAccount.id, unpaidAccount);

  const app = createServerApp({
    store: asStore(rawStore),
    getHealth: async () => ({ status: 'ok', configured: true, message: 'auth test' }),
    cookieSecure: false,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const post = async (url: string, body: unknown, auth?: { cookie: string; csrf?: string }) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth?.cookie) headers.Cookie = auth.cookie;
    if (auth?.csrf) headers['X-CSRF-Token'] = auth.csrf;
    const res = await fetch(`${baseUrl}${url}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
    const json = await res.json().catch(() => ({}));
    return { status: res.status, cookie, json };
  };

  const patch = async (url: string, body: unknown, auth: { cookie: string; csrf: string }) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: auth.cookie,
        'X-CSRF-Token': auth.csrf,
      },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  const get = async (url: string, auth?: { cookie: string }) => {
    const headers: Record<string, string> = {};
    if (auth?.cookie) headers.Cookie = auth.cookie;
    const res = await fetch(`${baseUrl}${url}`, { headers });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  let adminAuth = { cookie: '', csrf: '' };
  let issuedAccountId = '';
  let issuedUserNumber = '';
  let tempPassword = '';
  let replacementTempPassword = '';
  let firstCustomerAuth = { cookie: '', csrf: '' };
  let permanentCustomerAuth = { cookie: '', csrf: '' };
  const permanentPassword = 'ElevaPersonal!2027';

  try {
    await test('1. Admin login succeeds on /api/auth/admin/login', async () => {
      const r = await post('/api/auth/admin/login', { userNumber: 'ADMIN-001', password: 'ElevaAdmin!2026' });
      assert.equal(r.status, 200);
      assert.equal(r.json.account.role, 'admin');
      assert.ok(r.cookie.includes('eleva_sid='));
      assert.ok(r.json.csrfToken);
      adminAuth = { cookie: r.cookie, csrf: r.json.csrfToken };
    });

    await test('2. Admin login is strictly separated from customer /api/auth/login', async () => {
      const r = await post('/api/auth/login', { userNumber: 'ADMIN-001', password: 'ElevaAdmin!2026' });
      assert.equal(r.status, 401);
      assert.equal(r.json.code, 'INVALID_CREDENTIALS');
    });

    await test('3. Unverified payment customer cannot receive issued credentials', async () => {
      const r = await post(
        '/api/admin/customers/issue-credentials',
        {
          userNumber: 'ELV-BLOCK-01',
          fullName: 'Blocked Buyer',
          phone: '9876500001',
          packageCategory: 'C',
          paymentVerified: false,
        },
        adminAuth
      );
      assert.equal(r.status, 400);
    });

    await test('4. Admin issues User ID + one-time temporary password after payment verification', async () => {
      const r = await post(
        '/api/admin/customers/issue-credentials',
        {
          userNumber: 'ELV-NEW-001',
          fullName: 'Meera Nair',
          phone: '9876543210',
          packageCategory: 'C',
          pricingCategory: 'cat1',
          paymentVerified: true,
          paymentReference: 'UTR-2026-991',
          expiresInHours: 48,
        },
        adminAuth
      );
      assert.equal(r.status, 201);
      assert.equal(r.json.shownOnce, true);
      assert.equal(r.json.userNumber, 'ELV-NEW-001');
      assert.ok(typeof r.json.temporaryPassword === 'string' && r.json.temporaryPassword.length >= 10);
      assert.equal(r.json.account.mustChangePassword, true);
      assert.equal(r.json.account.status, 'active_pending_password_change');
      assert.equal(r.json.account.paymentVerified, true);
      assert.equal('passwordHash' in r.json.account, false);

      issuedAccountId = r.json.account.id;
      issuedUserNumber = r.json.userNumber;
      tempPassword = r.json.temporaryPassword;

      const stored = rawStore.accounts.get(issuedAccountId)!;
      assert.ok(stored.passwordHash?.startsWith('$scrypt$'));
      assert.notEqual(stored.passwordHash, tempPassword);
    });

    await test('5. Customer cannot sign in on Admin endpoint', async () => {
      const r = await post('/api/auth/admin/login', { userNumber: issuedUserNumber, password: tempPassword });
      assert.equal(r.status, 401);
    });

    await test('6. Unverified payment customer is blocked from customer login', async () => {
      const r = await post('/api/auth/login', { userNumber: 'ELV-UNPAID', password: 'UnpaidTemp!2026' });
      assert.equal(r.status, 403);
      assert.equal(r.json.code, 'PAYMENT_NOT_VERIFIED');
    });

    await test('7. Customer first login with User ID + temporary password succeeds', async () => {
      const r = await post('/api/auth/login', { userNumber: issuedUserNumber, password: tempPassword });
      assert.equal(r.status, 200);
      assert.equal(r.json.mustChangePassword, true);
      assert.equal(r.json.account.userNumber, issuedUserNumber);
      firstCustomerAuth = { cookie: r.cookie, csrf: r.json.csrfToken };
    });

    await test('8. First-login session is blocked from dashboard APIs until password change', async () => {
      const limitsRes = await get('/api/limits/me', firstCustomerAuth);
      assert.equal(limitsRes.status, 403);
      assert.equal(limitsRes.json.code, 'PASSWORD_CHANGE_REQUIRED');

      const ordersRes = await get('/api/orders', firstCustomerAuth);
      assert.equal(ordersRes.status, 403);
      assert.equal(ordersRes.json.code, 'PASSWORD_CHANGE_REQUIRED');

      const sessionRes = await get('/api/auth/session', firstCustomerAuth);
      assert.equal(sessionRes.status, 200);
      assert.equal(sessionRes.json.mustChangePassword, true);
    });

    await test('9. CSRF token is enforced on cookie-authenticated password change', async () => {
      const r = await post(
        '/api/auth/change-password',
        { currentPassword: tempPassword, newPassword: permanentPassword },
        { cookie: firstCustomerAuth.cookie }
      );
      assert.equal(r.status, 403);
      assert.equal(r.json.code, 'CSRF_TOKEN_INVALID');
    });

    await test('10. Forced password change forbids reusing temporary password', async () => {
      const r = await post(
        '/api/auth/change-password',
        { currentPassword: tempPassword, newPassword: tempPassword, confirmPassword: tempPassword },
        firstCustomerAuth
      );
      assert.equal(r.status, 400);
      assert.equal(r.json.code, 'PASSWORD_REUSE_FORBIDDEN');
    });

    await test('11. Customer sets personal password, clears mustChangePassword, and unlocks APIs', async () => {
      const r = await post(
        '/api/auth/change-password',
        { currentPassword: tempPassword, newPassword: permanentPassword, confirmPassword: permanentPassword },
        firstCustomerAuth
      );
      assert.equal(r.status, 200);
      assert.equal(r.json.mustChangePassword, false);
      assert.equal(r.json.account.status, 'active');
      permanentCustomerAuth = { cookie: r.cookie, csrf: r.json.csrfToken };

      // Old temp-login session was revoked
      const oldSession = await get('/api/auth/session', firstCustomerAuth);
      assert.equal(oldSession.status, 401);

      // Fresh session accesses protected APIs
      const limitsRes = await get('/api/limits/me', permanentCustomerAuth);
      assert.equal(limitsRes.status, 200);

      // DB marked temp password used & cleared expiry
      const stored = rawStore.accounts.get(issuedAccountId)!;
      assert.ok(stored.tempPasswordUsedAt);
      assert.equal(stored.tempPasswordExpiresAt, null);
    });

    await test('12. Temporary password cannot be reused after change; new password works', async () => {
      const oldLogin = await post('/api/auth/login', { userNumber: issuedUserNumber, password: tempPassword });
      assert.equal(oldLogin.status, 401);

      const newLogin = await post('/api/auth/login', { userNumber: issuedUserNumber, password: permanentPassword });
      assert.equal(newLogin.status, 200);
      assert.equal(newLogin.json.mustChangePassword, false);
      permanentCustomerAuth = { cookie: newLogin.cookie, csrf: newLogin.json.csrfToken };
    });

    await test('13. Customer cannot invoke Admin credential endpoints (RBAC)', async () => {
      const r = await post(
        '/api/admin/customers/issue-credentials',
        {
          userNumber: 'ELV-HACK',
          fullName: 'Hacker',
          phone: '9999999999',
          packageCategory: 'C',
          paymentVerified: true,
        },
        permanentCustomerAuth
      );
      assert.equal(r.status, 403);
      assert.equal(r.json.code, 'PERMISSION_DENIED');
    });

    await test('14. Admin suspends customer: active session revoked & login blocked', async () => {
      const suspend = await patch(
        `/api/admin/customers/${issuedAccountId}/status`,
        { status: 'suspended', reason: 'Payment chargeback review' },
        adminAuth
      );
      assert.equal(suspend.status, 200);
      assert.equal(suspend.json.account.status, 'suspended');

      const activeCheck = await get('/api/auth/session', permanentCustomerAuth);
      assert.equal(activeCheck.status, 401);

      const loginBlocked = await post('/api/auth/login', { userNumber: issuedUserNumber, password: permanentPassword });
      assert.equal(loginBlocked.status, 403);
      assert.equal(loginBlocked.json.code, 'ACCOUNT_SUSPENDED');

      // Reactivate
      const reactivate = await patch(
        `/api/admin/customers/${issuedAccountId}/status`,
        { status: 'active' },
        adminAuth
      );
      assert.equal(reactivate.status, 200);
      assert.equal(reactivate.json.account.status, 'active');
    });

    await test('15. Admin resets customer temp password: old password invalidated, fresh one works', async () => {
      const reset = await post(
        `/api/admin/customers/${issuedAccountId}/reset-temp-password`,
        { expiresInHours: 24 },
        adminAuth
      );
      assert.equal(reset.status, 200);
      assert.equal(reset.json.shownOnce, true);
      replacementTempPassword = reset.json.temporaryPassword;
      assert.notEqual(replacementTempPassword, tempPassword);

      const oldPersonal = await post('/api/auth/login', { userNumber: issuedUserNumber, password: permanentPassword });
      assert.equal(oldPersonal.status, 401);

      const tempOk = await post('/api/auth/login', { userNumber: issuedUserNumber, password: replacementTempPassword });
      assert.equal(tempOk.status, 200);
      assert.equal(tempOk.json.mustChangePassword, true);
    });

    await test('16. Expired temporary password is rejected on both login and password change', async () => {
      const stored = rawStore.accounts.get(issuedAccountId)!;
      stored.tempPasswordExpiresAt = new Date(Date.now() - 60_000).toISOString();

      const loginExpired = await post('/api/auth/login', {
        userNumber: issuedUserNumber,
        password: replacementTempPassword,
      });
      assert.equal(loginExpired.status, 403);
      assert.equal(loginExpired.json.code, 'TEMP_PASSWORD_EXPIRED');

      // Simulate an already-issued session whose temp password subsequently expired
      const rawTok = 'tok_expired_temp_pwd_check_1234567890';
      const rawCsrf = 'csrf_expired_temp_pwd_check_1234567890';
      await rawStore.createSession({
        accountId: issuedAccountId,
        role: 'customer',
        tokenHash: sha256Hex(rawTok),
        csrfTokenHash: sha256Hex(rawCsrf),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      const changeExpired = await post(
        '/api/auth/change-password',
        { currentPassword: replacementTempPassword, newPassword: 'AnotherPassword!2028', confirmPassword: 'AnotherPassword!2028' },
        { cookie: `eleva_sid=${rawTok}`, csrf: rawCsrf }
      );
      assert.equal(changeExpired.status, 403);
      assert.equal(changeExpired.json.code, 'TEMP_PASSWORD_EXPIRED');
    });

    await test('17. Logout revokes active session immediately', async () => {
      const out = await post('/api/auth/logout', {}, adminAuth);
      assert.equal(out.status, 200);
      const after = await get('/api/auth/session', adminAuth);
      assert.equal(after.status, 401);
    });

    await test('18. Invalid login credentials return 401', async () => {
      const bad = await post('/api/auth/login', { userNumber: 'UNKNOWN-USER-999', password: 'WrongPassword!1' });
      assert.equal(bad.status, 401);
      assert.equal(bad.json.code, 'INVALID_CREDENTIALS');
    });

    await test('19. Duplicate Member ID and invalid package are rejected', async () => {
      const adm = await post('/api/auth/admin/login', { userNumber: 'ADMIN-001', password: 'ElevaAdmin!2026' });
      assert.equal(adm.status, 200);
      const freshAdmin = { cookie: adm.cookie, csrf: adm.json.csrfToken };

      const dup = await post(
        '/api/admin/customers/issue-credentials',
        {
          userNumber: 'ELV-NEW-001',
          fullName: 'Duplicate Attempt',
          phone: '9876543211',
          packageCategory: 'C',
          paymentVerified: true,
        },
        freshAdmin
      );
      assert.equal(dup.status, 409);
      assert.equal(dup.json.code, 'DUPLICATE_USER_NUMBER');

      const badPkg = await post(
        '/api/admin/customers/issue-credentials',
        {
          userNumber: 'ELV-BADPKG-01',
          fullName: 'Invalid Package User',
          phone: '9876543212',
          packageCategory: 'Z',
          paymentVerified: true,
        },
        freshAdmin
      );
      assert.equal(badPkg.status, 400);
    });

    await test('20. Full Phase 1 member onboarding: profile gated, completed, verified in fresh session & Admin list, inactive revoked', async () => {
      // Fresh Admin login (previous adminAuth was logged out in test 17)
      const adm = await post('/api/auth/admin/login', { userNumber: 'ADMIN-001', password: 'ElevaAdmin!2026' });
      assert.equal(adm.status, 200);
      const freshAdmin = { cookie: adm.cookie, csrf: adm.json.csrfToken };

      // Create member ELV-P1-002
      const created = await post(
        '/api/admin/customers/issue-credentials',
        {
          userNumber: 'ELV-P1-002',
          fullName: 'Aarav Sharma',
          businessName: 'Sharma Fabrics',
          phone: '9800011223',
          packageCategory: 'B',
          pricingCategory: 'cat2',
          paymentVerified: true,
          expiresInHours: 48,
        },
        freshAdmin
      );
      assert.equal(created.status, 201);
      const memberId = created.json.account.id;
      const memberTempPwd = created.json.temporaryPassword;
      assert.equal(created.json.account.profileCompleted, false);

      // Admin list shows new member with pending password change & pending profile
      const listRes = await get('/api/admin/customers?search=ELV-P1-002', freshAdmin);
      assert.equal(listRes.status, 200);
      assert.equal(listRes.json.customers.length, 1);
      assert.equal(listRes.json.customers[0].mustChangePassword, true);
      assert.equal(listRes.json.customers[0].profileCompleted, false);

      // Member logs in with temp password
      const firstLogin = await post('/api/auth/login', { userNumber: 'ELV-P1-002', password: memberTempPwd });
      assert.equal(firstLogin.status, 200);
      assert.equal(firstLogin.json.mustChangePassword, true);
      assert.equal(firstLogin.json.profileCompleted, false);
      const tempAuth = { cookie: firstLogin.cookie, csrf: firstLogin.json.csrfToken };

      // Profile completion is blocked until temp password is changed
      const earlyProfile = await post(
        '/api/auth/complete-profile',
        {
          fullName: 'Aarav Sharma',
          phone: '9800011223',
          address: '14 Heritage Market Road',
          city: 'Kathmandu',
          state: 'Bagmati',
          postalCode: '44600',
        },
        tempAuth
      );
      assert.equal(earlyProfile.status, 403);
      assert.equal(earlyProfile.json.code, 'PASSWORD_CHANGE_REQUIRED');

      // Member changes password
      const memberNewPwd = 'AaravEleva!2027';
      const pwdChange = await post(
        '/api/auth/change-password',
        { currentPassword: memberTempPwd, newPassword: memberNewPwd, confirmPassword: memberNewPwd },
        tempAuth
      );
      assert.equal(pwdChange.status, 200);
      assert.equal(pwdChange.json.mustChangePassword, false);
      assert.equal(pwdChange.json.profileCompleted, false);
      const changedAuth = { cookie: pwdChange.cookie, csrf: pwdChange.json.csrfToken };

      // Member completes personal info
      const profileRes = await post(
        '/api/auth/complete-profile',
        {
          fullName: 'Aarav Sharma',
          businessName: 'Sharma Fabrics Pvt',
          phone: '9800011223',
          email: 'aarav@sharmafabrics.example',
          address: '14 Heritage Market Road',
          city: 'Kathmandu',
          state: 'Bagmati',
          postalCode: '44600',
          alternatePhone: '9800011224',
          nomineeName: 'Sita Sharma',
        },
        changedAuth
      );
      assert.equal(profileRes.status, 200);
      assert.equal(profileRes.json.profileCompleted, true);
      assert.equal(profileRes.json.account.city, 'Kathmandu');
      assert.equal(profileRes.json.account.nomineeName, 'Sita Sharma');

      // Member cannot access Admin customer list (RBAC)
      const memberAdminList = await get('/api/admin/customers', changedAuth);
      assert.equal(memberAdminList.status, 403);
      assert.equal(memberAdminList.json.code, 'PERMISSION_DENIED');

      // Logout & login from a second fresh independent client session
      await post('/api/auth/logout', {}, changedAuth);
      const oldTempRetry = await post('/api/auth/login', { userNumber: 'ELV-P1-002', password: memberTempPwd });
      assert.equal(oldTempRetry.status, 401);

      const secondDeviceLogin = await post('/api/auth/login', { userNumber: 'ELV-P1-002', password: memberNewPwd });
      assert.equal(secondDeviceLogin.status, 200);
      assert.equal(secondDeviceLogin.json.mustChangePassword, false);
      assert.equal(secondDeviceLogin.json.profileCompleted, true);
      const device2Auth = { cookie: secondDeviceLogin.cookie, csrf: secondDeviceLogin.json.csrfToken };

      const device2Session = await get('/api/auth/session', device2Auth);
      assert.equal(device2Session.status, 200);
      assert.equal(device2Session.json.account.userNumber, 'ELV-P1-002');
      assert.equal(device2Session.json.account.packageCategory, 'B');
      assert.equal(device2Session.json.account.city, 'Kathmandu');
      assert.equal(device2Session.json.account.profileCompleted, true);

      // Admin marks member inactive -> active session immediately revoked & login rejected
      const deactivate = await patch(
        `/api/admin/customers/${memberId}/status`,
        { status: 'inactive', reason: 'Controlled Phase 1 deactivation check' },
        freshAdmin
      );
      assert.equal(deactivate.status, 200);
      assert.equal(deactivate.json.account.status, 'inactive');

      const revokedCheck = await get('/api/auth/session', device2Auth);
      assert.equal(revokedCheck.status, 401);

      const inactiveLogin = await post('/api/auth/login', { userNumber: 'ELV-P1-002', password: memberNewPwd });
      assert.equal(inactiveLogin.status, 403);
      assert.equal(inactiveLogin.json.code, 'ACCOUNT_INACTIVE');
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log(`\nCustomer Temp-Password & Auth Separation Suite: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
