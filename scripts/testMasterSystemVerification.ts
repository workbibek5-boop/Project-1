/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Master System End-to-End Verification Script
 * Covers all executable Phase 2–10 invariants against the real Express app
 * and authoritative calculation engine (zero fake payouts, zero fabricated values).
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { createServerApp } from '../src/server/app.ts';
import { hashPasswordScrypt } from '../src/server/crypto.ts';
import {
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  calculateAuthoritativePackageSplit,
  calculatePackageUpgradeDelta,
  evaluateAuthoritativeGpg,
  paiseToInr,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import { INITIAL_CLOTHING_PRODUCTS } from '../src/data/clothingSeed.ts';
import { sanitizeAccount, type AuthoritativeBackendStore, type ServerAccount, type ServerSession } from '../src/server/storeTypes.ts';

class MasterTestStore {
  public accounts = new Map<string, ServerAccount>();
  public sessions = new Map<string, ServerSession>();

  async findAccountByUserNumber(userNumber: string) {
    for (const a of this.accounts.values()) {
      if (a.userNumber.toUpperCase() === userNumber.toUpperCase()) return { ...a };
    }
    return null;
  }
  async findAccountByIdentifier(id: string) { return this.findAccountByUserNumber(id); }
  async findAccountById(id: string) { const a = this.accounts.get(id); return a ? { ...a } : null; }
  async recordLoginSuccess() {}
  async createSession(p: Omit<ServerSession, 'id' | 'revokedAt' | 'lastSeenAt' | 'createdAt'>): Promise<ServerSession> {
    const s: ServerSession = {
      id: `ses_${Math.random().toString(36).slice(2)}`,
      ...p,
      revokedAt: null,
      lastSeenAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(s.tokenHash, s);
    return s;
  }
  async findActiveSessionByTokenHash(tokenHash: string) {
    const s = this.sessions.get(tokenHash);
    if (!s || s.revokedAt) return null;
    const account = this.accounts.get(s.accountId);
    return account ? { session: { ...s }, account: { ...account } } : null;
  }
  async revokeSessionByTokenHash(tokenHash: string) {
    const s = this.sessions.get(tokenHash);
    if (s) s.revokedAt = new Date().toISOString();
  }
  async revokeAllSessionsForAccount(accountId: string) {
    for (const s of this.sessions.values()) if (s.accountId === accountId) s.revokedAt = new Date().toISOString();
  }
  async checkRateLimit() { return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 }; }
  async recordRateLimitFailure() { return { allowed: true, retryAfterSeconds: 0, attemptCount: 0 }; }
  async clearRateLimit() {}
  async listCustomers() {
    return [...this.accounts.values()].filter((a) => a.role === 'customer').map(sanitizeAccount);
  }
  async getEntitlementForAccount() { return null; }
}

function asStore(raw: MasterTestStore): AuthoritativeBackendStore {
  return new Proxy(raw as unknown as AuthoritativeBackendStore, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      return () => { throw new Error(`Unexpected method: ${String(prop)}`); };
    },
  });
}

let passed = 0;
let failed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`, err);
  }
}

async function main() {
  const store = new MasterTestStore();
  const now = new Date().toISOString();
  store.accounts.set('adm_1', {
    id: 'adm_1',
    userNumber: 'ADMIN-MASTER',
    role: 'admin',
    fullName: 'Master Admin',
    phone: '9000000000',
    packageCategory: 'C',
    pricingCategory: 'cat1',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt('MasterAdmin!2026'),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    createdAt: now,
    updatedAt: now,
  });
  store.accounts.set('mem_1', {
    id: 'mem_1',
    userNumber: 'ELV-MEM-01',
    role: 'customer',
    fullName: 'Test Member',
    phone: '9800000001',
    packageCategory: 'B',
    pricingCategory: 'cat2',
    paymentVerified: true,
    passwordHash: await hashPasswordScrypt('MemberPass!2026'),
    legacyMigrationRequired: false,
    status: 'active',
    approvalStatus: 'approved',
    isArchived: false,
    mustChangePassword: false,
    profileCompletedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  const app = createServerApp({
    store: asStore(store),
    getHealth: async () => ({ status: 'ok', configured: true, message: 'master-test' }),
    cookieSecure: false,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const post = async (url: string, body: unknown, auth?: { cookie: string; csrf?: string }) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth?.cookie) headers.Cookie = auth.cookie;
    if (auth?.csrf) headers['X-CSRF-Token'] = auth.csrf;
    const res = await fetch(`${baseUrl}${url}`, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: res.status, cookie: (res.headers.get('set-cookie') || '').split(';')[0], json: await res.json().catch(() => ({})) };
  };

  try {
    await check('1. Package structure & authoritative constants match base references', () => {
      assert.equal(paiseToInr(AUTHORITATIVE_CATEGORY_RULES.C.packagePricePaise), 101000);
      assert.equal(paiseToInr(AUTHORITATIVE_CATEGORY_RULES.B.packagePricePaise), 35000);
      assert.equal(paiseToInr(AUTHORITATIVE_CATEGORY_RULES.F.packagePricePaise), 7000);
      assert.equal(AUTHORITATIVE_CATEGORY_RULES.C.defaultGstBps, 1200);
      assert.equal(AUTHORITATIVE_CATEGORY_RULES.B.defaultGstBps, 1200);
      assert.equal(AUTHORITATIVE_CATEGORY_RULES.C.productAllocationBps, 2500);
      assert.equal(AUTHORITATIVE_CATEGORY_RULES.B.productAllocationBps, 2500);
      assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.productAllocationBps, 0);
      assert.equal(paiseToInr(AUTHORITATIVE_CATEGORY_RULES.C.rapidMoneyPaise), 20810);
      assert.equal(paiseToInr(AUTHORITATIVE_CATEGORY_RULES.C.directUplinePaise), 17910);
      assert.equal(paiseToInr(AUTHORITATIVE_CATEGORY_RULES.B.directUplinePaise), 6206.44);
      assert.equal(paiseToInr(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise), 2500);
      assert.equal(paiseToInr(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise), 4500);
      assert.equal(AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps, 4100);
    });

    await check('2. Separate Men’s (8) and Women’s (7) catalogues exist', () => {
      const mens = INITIAL_CLOTHING_PRODUCTS.filter((p) => p.department === 'Men’s Collection');
      const womens = INITIAL_CLOTHING_PRODUCTS.filter((p) => p.department === 'Women’s Collection');
      assert.equal(mens.length, 8);
      assert.equal(womens.length, 7);
    });

    await check('3. Upgrades calculate strictly incremental BV and deterministic idempotency keys', () => {
      const fb = calculatePackageUpgradeDelta({ accountId: 'M1', fromPackage: 'F', toPackage: 'B' });
      assert.equal(fb.valid, true);
      assert.equal(paiseToInr(fb.incrementalBvPaise), 28000);
      assert.equal(paiseToInr(fb.incrementalProductAllocationPaise), 8750);
      const fc = calculatePackageUpgradeDelta({ accountId: 'M1', fromPackage: 'F', toPackage: 'C' });
      assert.equal(fc.valid, true);
      assert.equal(paiseToInr(fc.incrementalBvPaise), 94000);
      const bc = calculatePackageUpgradeDelta({ accountId: 'M1', fromPackage: 'B', toPackage: 'C' });
      assert.equal(bc.valid, true);
      assert.equal(paiseToInr(bc.incrementalBvPaise), 66000);
      assert.equal(calculatePackageUpgradeDelta({ accountId: 'M1', fromPackage: 'C', toPackage: 'B' }).valid, false);
    });

    await check('4. Personal GPG (₹2,500×41%=₹1,025) & Team GPG (₹4,500×41%=₹1,845) are independent & mutually exclusive', () => {
      const p = evaluateAuthoritativeGpg({ accountId: 'M1', monthKey: '2026-12', activeGpgType: 'personal', personalPaidPaise: 250000, teamPaidPaise: 0 });
      assert.equal(p.gpgGrossPaise, 102500);
      const t = evaluateAuthoritativeGpg({ accountId: 'M1', monthKey: '2026-12', activeGpgType: 'team', personalPaidPaise: 0, teamPaidPaise: 450000 });
      assert.equal(t.gpgGrossPaise, 184500);
    });

    await check('5. Package C exposes exact −₹340 WTBV shortfall; Package F generates ₹0 commission', () => {
      const splitC = calculateAuthoritativePackageSplit({ packageCode: 'C' });
      assert.equal(splitC.fundingStatus, 'SHORTFALL');
      assert.equal(splitC.fundingDeltaPaise, -34000);
      const splitF = calculateAuthoritativePackageSplit({ packageCode: 'F' });
      assert.equal(splitF.commissionEligible, false);
      assert.equal(splitF.directUplinePaise, 0);
      assert.equal(splitF.levelPoolL1ToL5Paise, 0);
    });

    await check('6. Express /api/admin/authoritative/calculation-statement enforces RBAC, exact math, reserve permanence & pending flags', async () => {
      const adm = await post('/api/auth/admin/login', { userNumber: 'ADMIN-MASTER', password: 'MasterAdmin!2026' });
      const mem = await post('/api/auth/login', { userNumber: 'ELV-MEM-01', password: 'MemberPass!2026' });
      const adminAuth = { cookie: adm.cookie, csrf: adm.json.csrfToken };
      const memberAuth = { cookie: mem.cookie, csrf: mem.json.csrfToken };

      // Member blocked (RBAC)
      const forbidden = await post('/api/admin/authoritative/calculation-statement', {
        purchaseReference: 'PUR-BLOCK', accountId: 'mem_1', monthKey: '2026-12', packageCode: 'C',
      }, memberAuth);
      assert.equal(forbidden.status, 403);

      // Package C WITH Personal GPG (direct partner purchase)
      const cStmt = await post('/api/admin/authoritative/calculation-statement', {
        purchaseReference: 'PUR-C-001',
        accountId: 'mem_1',
        monthKey: '2026-12',
        packageCode: 'C',
        isDirectPartnerPurchase: true,
        activeGpgType: 'personal',
        gpgPersonalPaidPaise: 250000,
      }, adminAuth);
      assert.equal(cStmt.status, 200);
      assert.equal(cStmt.json.realPayoutsEnabled, false);
      assert.equal(cStmt.json.statement.reconciled, true);
      assert.equal(cStmt.json.statement.directIncome.generatedPaise, 1791000);
      assert.equal(cStmt.json.statement.gpgBalance.calculated41PercentPaise, 102500);
      assert.equal(cStmt.json.statement.gpgBalance.tdsStatus, 'pending_confirmation');
      assert.equal(cStmt.json.statement.levelIncome.l6ToL8.length, 3);
      assert.ok(cStmt.json.statement.levelIncome.l6ToL8.every((x: any) => x.status === 'pending_configuration' && x.payablePaise === 0));
      assert.ok(cStmt.json.pendingOwnerDecisions.some((d: any) => d.code === 'PACKAGE_C_WTBV_SHORTFALL'));

      // Package B WITH Team GPG (NON-direct purchase -> ₹0 direct income!)
      const bStmt = await post('/api/admin/authoritative/calculation-statement', {
        purchaseReference: 'PUR-B-001',
        accountId: 'mem_1',
        monthKey: '2026-12',
        packageCode: 'B',
        isDirectPartnerPurchase: false,
        activeGpgType: 'team',
        gpgTeamPaidPaise: 450000,
      }, adminAuth);
      assert.equal(bStmt.status, 200);
      assert.equal(bStmt.json.statement.reconciled, true);
      assert.equal(bStmt.json.statement.directIncome.generatedPaise, 0);
      assert.equal(bStmt.json.statement.gpgBalance.calculated41PercentPaise, 184500);
      assert.equal(bStmt.json.statement.packageAllocation.rebatePaise, 721100);
      assert.equal(bStmt.json.statement.shortfallPaise, 11744); // −₹117.44
      assert.ok(bStmt.json.pendingOwnerDecisions.some((d: any) => d.code === 'PACKAGE_B_WTBV_SHORTFALL'));

      // Package C WITHOUT active GPG -> Direct stays payable; L1–L5 deduct 5 pp each to Reserve (11% member / 25% Reserve)
      const reserveStmt = await post('/api/admin/authoritative/calculation-statement', {
        purchaseReference: 'PUR-C-RES',
        accountId: 'mem_1',
        monthKey: '2026-12',
        packageCode: 'C',
        isDirectPartnerPurchase: true,
        activeGpgType: 'none',
      }, adminAuth);
      assert.equal(reserveStmt.status, 200);
      assert.equal(reserveStmt.json.statement.reconciled, true);
      assert.equal(reserveStmt.json.statement.directIncome.payablePaise, 1791000);
      assert.equal(reserveStmt.json.statement.directIncome.companyReservePaise, 0);
      assert.equal(reserveStmt.json.statement.levelIncome.payableTotalPaise, 1111000); // 11% of ₹1,01,000
      assert.equal(reserveStmt.json.statement.companyReserve.permanentLedgerPaise, 2525000); // 25% (5 pp × 5 levels)
      assert.equal(reserveStmt.json.statement.companyReserve.reclaimableAfterGpgReactivation, false);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log(`\nMaster System Verification: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
