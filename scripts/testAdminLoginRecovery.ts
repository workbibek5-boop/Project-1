/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Isolated Authentication & Authorization Test Suite — Admin Login Recovery (ELEVA-OWNER)
 *
 * Zero mutations to production Cloud SQL PostgreSQL: uses an isolated in-memory store
 * implementing the exact contract of PostgresPackageLimitStore so the live database stays
 * clean (0 accounts) for the real owner to claim ELEVA-OWNER securely.
 *
 * Run: npx tsx scripts/testAdminLoginRecovery.ts
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { createServerApp } from '../src/server/app.ts';
import { hashPasswordScrypt, sha256Hex, verifyPasswordScrypt } from '../src/server/crypto.ts';
import { ROLE_PERMISSION_MATRIX, hasPermission } from '../src/server/rbac.ts';
import type { ServerAccount, StoreActionResult } from '../src/server/storeTypes.ts';

interface AuditRow {
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

class IsolatedAdminRecoveryStore {
  public accounts: ServerAccount[] = [];
  public sessions: Array<{
    id: string;
    accountId: string;
    role: string;
    tokenHash: string;
    csrfTokenHash: string;
    expiresAt: string;
    revokedAt: string | null;
  }> = [];
  public rateLimits = new Map<string, { count: number; lockedUntil: number | null }>();
  public auditLogs: AuditRow[] = [];

  async checkHealth() {
    return { status: 'ok' as const, message: 'isolated test store' };
  }

  async countAdminAccounts(): Promise<number> {
    return this.accounts.filter((a) => a.role === 'admin').length;
  }

  async findAccountByUserNumber(userNumber: string): Promise<ServerAccount | null> {
    const norm = userNumber.trim().toUpperCase();
    return this.accounts.find((a) => a.userNumber.trim().toUpperCase() === norm) ?? null;
  }

  async findAccountByIdentifier(identifier: string): Promise<ServerAccount | null> {
    const norm = identifier.trim().toUpperCase();
    return (
      this.accounts.find(
        (a) =>
          a.userNumber.trim().toUpperCase() === norm ||
          (a.employeeId && a.employeeId.trim().toUpperCase() === norm) ||
          (a.username && a.username.trim().toUpperCase() === norm)
      ) ?? null
    );
  }

  async checkRateLimit(bucketKey: string, _max: number, _winMs: number, _lockMs: number) {
    const entry = this.rateLimits.get(bucketKey);
    if (entry?.lockedUntil && entry.lockedUntil > Date.now()) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - Date.now()) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async recordRateLimitFailure(bucketKey: string, max: number, _winMs: number, lockMs: number) {
    const cur = this.rateLimits.get(bucketKey) ?? { count: 0, lockedUntil: null };
    const nextCount = cur.count + 1;
    this.rateLimits.set(bucketKey, {
      count: nextCount,
      lockedUntil: nextCount >= max ? Date.now() + lockMs : null,
    });
  }

  async clearRateLimit(bucketKey: string) {
    this.rateLimits.delete(bucketKey);
  }

  async recordLoginSuccess(accountId: string) {
    const acc = this.accounts.find((a) => a.id === accountId);
    if (acc) acc.lastLoginAt = new Date().toISOString();
  }

  async createSession(params: {
    accountId: string;
    role: string;
    tokenHash: string;
    csrfTokenHash: string;
    expiresAt: string;
  }) {
    const sess = {
      id: `sess-${this.sessions.length + 1}`,
      accountId: params.accountId,
      role: params.role,
      tokenHash: params.tokenHash,
      csrfTokenHash: params.csrfTokenHash,
      expiresAt: params.expiresAt,
      revokedAt: null,
    };
    this.sessions.push(sess);
    return sess;
  }

  async findSessionByTokenHash(tokenHash: string) {
    const sess = this.sessions.find(
      (s) => s.tokenHash === tokenHash && !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now()
    );
    if (!sess) return null;
    const account = this.accounts.find((a) => a.id === sess.accountId);
    if (!account) return null;
    return { session: sess, account };
  }

  async findActiveSessionByTokenHash(tokenHash: string) {
    return this.findSessionByTokenHash(tokenHash);
  }

  async getEntitlementForAccount() {
    return null;
  }

  async revokeSessionByTokenHash(tokenHash: string) {
    const sess = this.sessions.find((s) => s.tokenHash === tokenHash);
    if (sess) sess.revokedAt = new Date().toISOString();
  }

  async claimInitialOwnerAdmin(params: {
    userNumber: string;
    passwordHash: string;
    fullName?: string;
    phone?: string;
    email?: string;
    ipAddress?: string;
  }): Promise<StoreActionResult<{ account: ServerAccount }>> {
    const norm = params.userNumber.trim().toUpperCase();
    if (norm !== 'ELEVA-OWNER') {
      return { ok: false, status: 400, code: 'INVALID_OWNER_USER_ID', error: 'Must be ELEVA-OWNER' };
    }
    if (!params.passwordHash.startsWith('$scrypt$')) {
      return { ok: false, status: 400, code: 'INVALID_PASSWORD_HASH', error: 'Must be scrypt' };
    }
    if (this.accounts.some((a) => a.role === 'admin')) {
      return {
        ok: false,
        status: 409,
        code: 'ADMIN_ALREADY_CLAIMED',
        error: 'One-time owner setup is permanently locked.',
      };
    }
    if (this.accounts.some((a) => a.userNumber.trim().toUpperCase() === norm)) {
      return { ok: false, status: 409, code: 'ADMIN_CLAIM_CONFLICT', error: 'Conflict' };
    }
    const now = new Date().toISOString();
    const account: ServerAccount = {
      id: `adm-${this.accounts.length + 1}`,
      userNumber: norm,
      role: 'admin',
      adminRoleCode: 'super_admin',
      permissions: [],
      fullName: params.fullName || 'ELEVA Owner',
      businessName: 'ELEVA TEXTILE PVT LTD',
      phone: params.phone || '0000000000',
      email: params.email || null,
      packageCategory: 'F',
      pricingCategory: 'cat3',
      paymentVerified: true,
      passwordHash: params.passwordHash,
      legacyMigrationRequired: false,
      status: 'active',
      approvalStatus: 'approved',
      isArchived: false,
      mustChangePassword: false,
      createdBy: 'one_time_owner_claim',
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.push(account);
    this.auditLogs.push({
      action: 'ADMIN_OWNER_CLAIMED',
      entityType: 'accounts',
      entityId: account.id,
      after: {
        userNumber: account.userNumber,
        role: account.role,
        adminRoleCode: account.adminRoleCode,
        status: account.status,
        approvalStatus: account.approvalStatus,
        ipAddress: params.ipAddress || null,
      },
    });
    return { ok: true, status: 201, data: { account } };
  }

  async ensureBootstrapAdmin(params: { userNumber: string; passwordHash: string }) {
    const norm = params.userNumber.trim().toUpperCase();
    const existing = this.accounts.find((a) => a.userNumber.toUpperCase() === norm);
    if (existing) {
      if (existing.role !== 'admin' || existing.status !== 'active' || existing.isArchived) {
        return { ok: false, status: 409, code: 'ADMIN_BOOTSTRAP_CONFLICT', error: 'Conflict' };
      }
      return { ok: true, status: 200, data: { account: existing, action: 'unchanged' as const } };
    }
    const now = new Date().toISOString();
    const account: ServerAccount = {
      id: `adm-${this.accounts.length + 1}`,
      userNumber: norm,
      role: 'admin',
      adminRoleCode: 'super_admin',
      permissions: [],
      fullName: 'Eleva Administrator',
      phone: '0000000000',
      packageCategory: 'F',
      pricingCategory: 'cat3',
      paymentVerified: true,
      passwordHash: params.passwordHash,
      legacyMigrationRequired: false,
      status: 'active',
      approvalStatus: 'approved',
      isArchived: false,
      mustChangePassword: false,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.push(account);
    return { ok: true, status: 201, data: { account, action: 'created' as const } };
  }

  async rotateAdminCredential(params: {
    targetUserNumber: string;
    passwordHash: string;
    actorId: string;
    reason: string;
    archiveSupersededAdmins?: boolean;
  }) {
    const norm = params.targetUserNumber.trim().toUpperCase();
    let acc = this.accounts.find((a) => a.userNumber.toUpperCase() === norm);
    if (!acc) {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Not found' };
    }
    if (acc.role !== 'admin') {
      return { ok: false, status: 409, code: 'ADMIN_RESET_CONFLICT', error: 'Not admin' };
    }
    acc.passwordHash = params.passwordHash;
    acc.adminRoleCode = 'super_admin';
    acc.status = 'active';
    acc.approvalStatus = 'approved';
    acc.isArchived = false;
    acc.mustChangePassword = false;

    let revokedSessionCount = 0;
    const adminIds = new Set(this.accounts.filter((a) => a.role === 'admin').map((a) => a.id));
    for (const s of this.sessions) {
      if (!s.revokedAt && adminIds.has(s.accountId)) {
        s.revokedAt = new Date().toISOString();
        revokedSessionCount++;
      }
    }
    const archivedAdminIds: string[] = [];
    if (params.archiveSupersededAdmins) {
      for (const a of this.accounts) {
        if (a.role === 'admin' && a.id !== acc.id && (!a.isArchived || a.status === 'active')) {
          a.status = 'inactive';
          a.isArchived = true;
          archivedAdminIds.push(a.id);
        }
      }
    }
    for (const key of Array.from(this.rateLimits.keys())) {
      if (key.endsWith(`:${norm}`)) this.rateLimits.delete(key);
    }
    this.auditLogs.push({
      action: 'ADMIN_CREDENTIAL_RESET',
      entityType: 'accounts',
      entityId: acc.id,
      before: { revokedSessionCount, archivedAdminIds },
      after: {
        userNumber: acc.userNumber,
        role: acc.role,
        adminRoleCode: acc.adminRoleCode,
        status: acc.status,
        reason: params.reason,
        revokedSessionCount,
        archivedAdminIds,
      },
    });
    return { ok: true, status: 200, data: { account: acc, action: 'rotated' as const, revokedSessionCount, archivedAdminIds } };
  }

  async listAuditLogs() {
    return this.auditLogs;
  }

  async getLimitsForAccount() {
    return null;
  }

  async listAccountsForAdmin() {
    return this.accounts;
  }
}

async function startTestServer(
  store: IsolatedAdminRecoveryStore,
  opts?: { adminUserNumber?: string; adminPassword?: string }
) {
  const app = createServerApp({
    store: store as any,
    cookieSecure: false,
    trustProxy: false,
    adminUserNumber: opts?.adminUserNumber ?? '',
    adminPassword: opts?.adminPassword ?? '',
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let passed = 0;
let failed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.message : String(err));
    failed++;
  }
}

async function run() {
  console.log('ELEVA TEXTILE PVT LTD — Admin Login Recovery Test Suite (Isolated)');

  // Test 1: Env-configured lock blocks web claim
  const envStore = new IsolatedAdminRecoveryStore();
  const envSrv = await startTestServer(envStore, {
    adminUserNumber: 'ELEVA-OWNER',
    adminPassword: 'EnvBootstrapPassword!2026',
  });
  try {
    await test('1. Setup status reports unavailable & claim-owner rejects when env bootstrap is set', async () => {
      const sRes = await fetch(`${envSrv.baseUrl}/api/auth/admin/setup-status`);
      const sJson = await sRes.json();
      assert.equal(sRes.status, 200);
      assert.equal(sJson.claimAvailable, false);
      assert.equal(sJson.reason, 'ENV_BOOTSTRAP_CONFIGURED');

      const cRes = await fetch(`${envSrv.baseUrl}/api/auth/admin/claim-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'ELEVA-OWNER',
          newPassword: 'OwnerChosenPassword!2026',
          confirmPassword: 'OwnerChosenPassword!2026',
        }),
      });
      assert.equal(cRes.status, 409);
      assert.equal((await cRes.json()).code, 'ENV_BOOTSTRAP_ACTIVE');
    });
  } finally {
    await envSrv.close();
  }

  // Main isolated recovery store (zero admins, no env secret)
  const store = new IsolatedAdminRecoveryStore();
  const srv = await startTestServer(store);
  const ownerInitialPw = 'ElevaOwner!Strong#2026';
  const ownerRotatedPw = 'ElevaOwner!Rotated#2027';
  let claimedCookie = '';
  let claimedCsrf = '';

  try {
    await test('2. Setup status reports claimAvailable=true when 0 admins and no env secret', async () => {
      const res = await fetch(`${srv.baseUrl}/api/auth/admin/setup-status`);
      const json = await res.json();
      assert.equal(res.status, 200);
      assert.equal(json.claimAvailable, true);
      assert.equal(json.ownerUserNumber, 'ELEVA-OWNER');
    });

    await test('3. Claim rejects invalid User ID, short password, and mismatched confirmation', async () => {
      const r1 = await fetch(`${srv.baseUrl}/api/auth/admin/claim-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'WRONG-ID',
          newPassword: ownerInitialPw,
          confirmPassword: ownerInitialPw,
        }),
      });
      assert.equal(r1.status, 400);

      const r2 = await fetch(`${srv.baseUrl}/api/auth/admin/claim-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'ELEVA-OWNER',
          newPassword: 'short',
          confirmPassword: 'short',
        }),
      });
      assert.equal(r2.status, 400);

      const r3 = await fetch(`${srv.baseUrl}/api/auth/admin/claim-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'ELEVA-OWNER',
          newPassword: ownerInitialPw,
          confirmPassword: 'DifferentPassword!2026',
        }),
      });
      assert.equal(r3.status, 400);
    });

    await test('4. Claim creates ELEVA-OWNER with super_admin, salted scrypt hash, and password-free audit log', async () => {
      const res = await fetch(`${srv.baseUrl}/api/auth/admin/claim-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'eleva-owner',
          newPassword: ownerInitialPw,
          confirmPassword: ownerInitialPw,
          fullName: 'ELEVA Owner',
        }),
      });
      assert.equal(res.status, 201);
      claimedCookie = (res.headers.get('set-cookie') || '').split(';')[0];
      const json = await res.json();
      claimedCsrf = json.csrfToken;
      assert.equal(json.account.userNumber, 'ELEVA-OWNER');
      assert.equal(json.account.role, 'admin');
      assert.equal(json.account.adminRoleCode, 'super_admin');
      assert.equal(json.account.status, 'active');
      assert.equal(json.account.approvalStatus, 'approved');
      assert.equal(json.setupLocked, true);
      assert.equal('passwordHash' in json.account, false);

      const dbRow = store.accounts[0];
      assert.ok(dbRow.passwordHash?.startsWith('$scrypt$'));
      assert.notEqual(dbRow.passwordHash, ownerInitialPw);
      assert.equal(await verifyPasswordScrypt(ownerInitialPw, dbRow.passwordHash), true);
      assert.equal(await verifyPasswordScrypt('WrongPassword!2026', dbRow.passwordHash), false);

      const audit = store.auditLogs.find((a) => a.action === 'ADMIN_OWNER_CLAIMED');
      assert.ok(audit);
      const serialized = JSON.stringify(audit);
      assert.equal(serialized.includes(ownerInitialPw), false);
      assert.equal(serialized.includes(dbRow.passwordHash!), false);
    });

    await test('5. One-time setup is permanently locked after ELEVA-OWNER creation', async () => {
      const sRes = await fetch(`${srv.baseUrl}/api/auth/admin/setup-status`);
      const sJson = await sRes.json();
      assert.equal(sJson.claimAvailable, false);
      assert.equal(sJson.reason, 'ADMIN_ALREADY_EXISTS');

      const cRes = await fetch(`${srv.baseUrl}/api/auth/admin/claim-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userNumber: 'ELEVA-OWNER',
          newPassword: 'AttackerPassword!9999',
          confirmPassword: 'AttackerPassword!9999',
        }),
      });
      assert.equal(cRes.status, 409);
      assert.equal((await cRes.json()).code, 'ADMIN_ALREADY_CLAIMED');
    });

    await test('6. SUPER_ADMIN permissions and protected route access enforced', async () => {
      const owner = store.accounts[0];
      for (const perm of ROLE_PERMISSION_MATRIX.super_admin) {
        assert.equal(hasPermission(owner, perm), true, `Missing permission ${perm}`);
      }
      const r = await fetch(`${srv.baseUrl}/api/admin/rbac/roles`, {
        headers: { Cookie: claimedCookie, 'X-CSRF-Token': claimedCsrf },
      });
      assert.equal(r.status, 200);
    });

    await test('7. Customer account is rejected on Admin routes (403)', async () => {
      const custPwHash = await hashPasswordScrypt('CustomerPass!2026');
      store.accounts.push({
        id: 'cust-1',
        userNumber: 'C1',
        role: 'customer',
        fullName: 'Test Customer',
        phone: '9800000001',
        packageCategory: 'C',
        pricingCategory: 'cat1',
        paymentVerified: true,
        passwordHash: custPwHash,
        legacyMigrationRequired: false,
        status: 'active',
        approvalStatus: 'approved',
        isArchived: false,
        mustChangePassword: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'C1', password: 'CustomerPass!2026' }),
      });
      assert.equal(loginRes.status, 200);
      const custCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];

      const admRes = await fetch(`${srv.baseUrl}/api/admin/rbac/roles`, {
        headers: { Cookie: custCookie },
      });
      assert.equal(admRes.status, 403);
    });

    await test('8. Successful ELEVA-OWNER login & incorrect password rejection', async () => {
      const bad = await fetch(`${srv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: 'WrongPassword!1234' }),
      });
      assert.equal(bad.status, 401);

      const good = await fetch(`${srv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: ownerInitialPw }),
      });
      assert.equal(good.status, 200);
      const json = await good.json();
      assert.equal(json.account.userNumber, 'ELEVA-OWNER');
      assert.equal(json.account.adminRoleCode, 'super_admin');
    });

    await test('9. Rotation revokes old Admin sessions, rejects old password, and logs password-free audit', async () => {
      const newHash = await hashPasswordScrypt(ownerRotatedPw);
      const rot = await store.rotateAdminCredential({
        targetUserNumber: 'ELEVA-OWNER',
        passwordHash: newHash,
        actorId: 'cli_owner_recovery',
        reason: 'Test rotation',
      });
      assert.equal(rot.ok, true);
      assert.ok(rot.data!.revokedSessionCount >= 1);

      // Old session cookie MUST now be rejected
      const oldSessRes = await fetch(`${srv.baseUrl}/api/admin/rbac/roles`, {
        headers: { Cookie: claimedCookie },
      });
      assert.equal(oldSessRes.status, 401);

      // Old password rejected, new password accepted
      const oldPwRes = await fetch(`${srv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: ownerInitialPw }),
      });
      assert.equal(oldPwRes.status, 401);

      const newPwRes = await fetch(`${srv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: ownerRotatedPw }),
      });
      assert.equal(newPwRes.status, 200);

      const audit = store.auditLogs.find((a) => a.action === 'ADMIN_CREDENTIAL_RESET');
      assert.ok(audit);
      const serialized = JSON.stringify(audit);
      assert.equal(serialized.includes(ownerRotatedPw), false);
      assert.equal(serialized.includes(newHash), false);
    });

    await test('10. Rate limiting locks out after 5 consecutive failed Admin logins (429)', async () => {
      for (let i = 0; i < 5; i++) {
        const r = await fetch(`${srv.baseUrl}/api/auth/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: `BadPass#${i}999` }),
        });
        assert.equal(r.status, 401);
      }
      const locked = await fetch(`${srv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: ownerRotatedPw }),
      });
      assert.equal(locked.status, 429);
      assert.ok(locked.headers.get('retry-after'));
    });
  } finally {
    await srv.close();
  }

  // Test 11: ADMIN_PASSWORD env fallback CANNOT bypass an existing DB admin password hash
  const bypassStore = new IsolatedAdminRecoveryStore();
  const dbOnlyPw = 'DatabaseRealPassword!2026';
  const staleEnvPw = 'StaleEnvPassword!9999';
  bypassStore.accounts.push({
    id: 'adm-existing',
    userNumber: 'ELEVA-OWNER',
    role: 'admin',
    adminRoleCode: 'super_admin',
    permissions: [],
    fullName: 'ELEVA Owner',
    phone: '0000000000',
    packageCategory: 'F',
    pricingCategory: 'cat3',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt(dbOnlyPw),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const bypassSrv = await startTestServer(bypassStore, {
    adminUserNumber: 'ELEVA-OWNER',
    adminPassword: staleEnvPw,
  });
  try {
    await test('11. ADMIN_PASSWORD env fallback cannot bypass existing DB admin password hash', async () => {
      const envAttempt = await fetch(`${bypassSrv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: staleEnvPw }),
      });
      assert.equal(envAttempt.status, 401);

      const dbAttempt = await fetch(`${bypassSrv.baseUrl}/api/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userNumber: 'ELEVA-OWNER', password: dbOnlyPw }),
      });
      assert.equal(dbAttempt.status, 200);
    });
  } finally {
    await bypassSrv.close();
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
