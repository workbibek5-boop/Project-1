/**
 * ELEVA TEXTILE PVT LTD — Phase 1A Safety Fixes Verification Suite
 * Covers: P003, P004 (static DDL check only), P012, P014
 *
 * IMPORTANT:
 * - Uses an isolated IN-MEMORY PostgreSQL Pool harness + real Express HTTP server.
 * - Does NOT connect to or modify live Cloud SQL.
 * - Explicitly reports real isolated PostgreSQL trigger execution as SKIPPED
 *   because no local PostgreSQL server binary is installed in this container.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { createServerApp } from '../src/server/app.ts';
import {
  CalculationBatchService,
  buildDeterministicBatchIdempotencyKey,
  AUTHORITATIVE_ENGINE_VERSION,
} from '../src/server/calculationBatchService.ts';
import { PostgresMatrixIntegrationService, ReserveLedgerWriteError } from '../src/server/pgMatrixIntegration.ts';
import { CURRENT_APPROVAL_GATE_STATE } from '../src/config/ownerAuthorizationAudit.ts';

interface TxSnapshot {
  batches: Map<string, any>;
  pendingIncome: any[];
  approvedIncome: any[];
  walletLedger: any[];
  settlements: any[];
  auditLogs: any[];
  allocations: any[];
  commissionEntries: any[];
  reserveEntries: any[];
}

function createIsolatedBatchPool(options?: { failOnInsertBatch?: boolean }) {
  const state: TxSnapshot = {
    batches: new Map(),
    pendingIncome: [],
    approvedIncome: [],
    walletLedger: [],
    settlements: [],
    auditLogs: [],
    allocations: [],
    commissionEntries: [],
    reserveEntries: [],
  };

  // Simple async mutex to mirror PostgreSQL pg_advisory_xact_lock serialization
  const lockQueues = new Map<string, Promise<void>>();
  const acquireLock = async (key: string): Promise<() => void> => {
    const prev = lockQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    lockQueues.set(key, prev.then(() => next));
    await prev;
    return release;
  };

  const handleQuery = async (
    sql: string,
    params: any[] = [],
    txLocks?: Array<() => void>,
    txStaged?: { batches: Map<string, any>; pendingIncome: any[]; approvedIncome: any[]; walletLedger: any[]; settlements: any[] }
  ) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const batches = txStaged?.batches ?? state.batches;
    const pending = txStaged?.pendingIncome ?? state.pendingIncome;
    const approved = txStaged?.approvedIncome ?? state.approvedIncome;
    const wallet = txStaged?.walletLedger ?? state.walletLedger;
    const settlements = txStaged?.settlements ?? state.settlements;

    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('SELECT pg_advisory_xact_lock')) {
      const release = await acquireLock(String(params[0]));
      txLocks?.push(release);
      return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO audit_logs')) {
      state.auditLogs.push({
        id: params[0],
        actorId: params[1],
        action: params[2],
        entityType: params[3],
        entityId: params[4],
        before: params[5],
        after: params[6],
      });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('SELECT * FROM calculation_batches WHERE idempotency_key = $1')) {
      for (const row of state.batches.values()) {
        if (row.idempotency_key === params[0]) return { rows: [{ ...row }], rowCount: 1 };
      }
      for (const row of batches.values()) {
        if (row.idempotency_key === params[0]) return { rows: [{ ...row }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('SELECT * FROM calculation_batches WHERE id = $1')) {
      const row = batches.get(params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (q.startsWith('SELECT * FROM calculation_batches WHERE')) {
      const env = params[0];
      const rows = [...batches.values()].filter((r) => r.environment === env);
      return { rows, rowCount: rows.length };
    }
    if (q.startsWith('SELECT a.id, a.user_number')) {
      return {
        rows: [
          {
            id: 'acc-test-1',
            user_number: 'ELV-TST-0001',
            full_name: 'Test Member',
            package_category: 'C',
            status: 'active',
            rank_code: 'FRANCHISE',
            is_senior_s: false,
            is_present: true,
            carried_forward_bv_paise: 0,
            rolling_3m_team_bv_paise: 0,
            gpg_qualified: true,
            personal_gpg_paise: 200100,
            team_gpg_paise: 0,
          },
        ],
        rowCount: 1,
      };
    }
    if (q.startsWith('SELECT COALESCE(SUM(amount_paise), 0) AS bv_sum')) {
      return { rows: [{ bv_sum: 1000000 }], rowCount: 1 };
    }
    if (q.startsWith('WITH RECURSIVE downline')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('WITH RECURSIVE upline')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('INSERT INTO calculation_batches')) {
      if (options?.failOnInsertBatch) {
        throw new Error('SIMULATED_BATCH_INSERT_FAILURE');
      }
      const idempotencyKey = params[17];
      for (const row of batches.values()) {
        if (row.idempotency_key === idempotencyKey) {
          return { rows: [], rowCount: 0 }; // ON CONFLICT DO NOTHING
        }
      }
      const row = {
        id: params[0],
        batch_code: params[1],
        environment: params[2],
        month_key: params[3],
        engine_version: params[4],
        scope_type: params[5],
        scope_account_id: params[6],
        status: params[7],
        total_members: params[8],
        total_gross_paise: params[9],
        total_senior_override_paise: params[10],
        total_company_reserve_paise: params[11],
        total_tax_paise: params[12],
        total_net_payable_paise: params[13],
        rules_snapshot_jsonb: JSON.parse(params[14]),
        summary_jsonb: JSON.parse(params[15]),
        blocked_reasons_jsonb: JSON.parse(params[16]),
        idempotency_key: idempotencyKey,
        created_by: params[18],
      };
      batches.set(row.id, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO member_pending_income')) {
      pending.push({
        id: params[0],
        calculation_batch_id: params[5],
        account_id: params[4],
        net_amount_paise: params[9],
        status: 'pending',
        idempotency_key: params[10],
      });
      return { rows: [], rowCount: 1 };
    }
    if (
      q.startsWith('SELECT * FROM member_pending_income WHERE calculation_batch_id = $1') ||
      q.startsWith('SELECT p.* FROM member_pending_income p WHERE p.calculation_batch_id = $1')
    ) {
      const approvedPendingIds = new Set(approved.map((a: any) => a.pending_income_id));
      const rows = pending.filter(
        (p) => p.calculation_batch_id === params[0] && p.status === 'pending' && !approvedPendingIds.has(p.id)
      );
      return { rows, rowCount: rows.length };
    }
    if (q.startsWith('INSERT INTO member_approved_income')) {
      approved.push({
        id: params[0],
        account_id: params[4],
        pending_income_id: params[5],
        amount_paise: params[7],
        idempotency_key: params[8],
      });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('SELECT balance_after_paise FROM wallet_ledger')) {
      const rows = wallet.filter((w) => w.environment === params[0] && w.account_id === params[1]);
      const last = rows[rows.length - 1];
      return { rows: last ? [{ balance_after_paise: last.balance_after_paise }] : [], rowCount: last ? 1 : 0 };
    }
    if (q.startsWith('INSERT INTO wallet_ledger')) {
      const isCredit = q.includes("'credit'");
      wallet.push({
        id: params[0],
        environment: params[2],
        account_id: params[3],
        entry_direction: isCredit ? 'credit' : 'debit',
        amount_paise: isCredit ? params[6] : params[5],
        balance_after_paise: isCredit ? params[7] : params[6],
        idempotency_key: isCredit ? params[8] : params[7],
      });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('UPDATE calculation_batches SET status = \'approved\'')) {
      const row = batches.get(params[0]);
      if (row) {
        row.status = 'approved';
        row.approved_by = params[1];
        batches.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (q.startsWith('INSERT INTO withdrawal_settlement_ledger')) {
      const sRow = {
        id: params[0],
        environment: params[2],
        account_id: params[3],
        amount_paise: params[6],
        payment_reference: params[8],
        status: 'settled',
      };
      settlements.push(sRow);
      return { rows: [sRow], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO senior_override_ledger') || q.startsWith('INSERT INTO company_reserve_ledger')) {
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL in isolated batch harness: ${q}`);
  };

  const pool = {
    query: (sql: string, params?: any[]) => handleQuery(sql, params),
    connect: async () => {
      const txLocks: Array<() => void> = [];
      let txStaged = {
        batches: new Map(state.batches),
        pendingIncome: [...state.pendingIncome],
        approvedIncome: [...state.approvedIncome],
        walletLedger: [...state.walletLedger],
        settlements: [...state.settlements],
      };
      return {
        query: async (sql: string, params?: any[]) => {
          const q = sql.replace(/\s+/g, ' ').trim();
          if (q === 'BEGIN') {
            txStaged = {
              batches: new Map(state.batches),
              pendingIncome: [...state.pendingIncome],
              approvedIncome: [...state.approvedIncome],
              walletLedger: [...state.walletLedger],
              settlements: [...state.settlements],
            };
            return { rows: [], rowCount: 0 };
          }
          if (q === 'COMMIT') {
            for (const [k, v] of txStaged.batches.entries()) {
              if (!state.batches.has(k)) state.batches.set(k, v);
              else state.batches.set(k, v);
            }
            state.pendingIncome = txStaged.pendingIncome;
            state.approvedIncome = txStaged.approvedIncome;
            state.walletLedger = txStaged.walletLedger;
            state.settlements = txStaged.settlements;
            while (txLocks.length) txLocks.pop()!();
            return { rows: [], rowCount: 0 };
          }
          if (q === 'ROLLBACK') {
            while (txLocks.length) txLocks.pop()!();
            return { rows: [], rowCount: 0 };
          }
          return handleQuery(sql, params, txLocks, txStaged);
        },
        release: () => {
          while (txLocks.length) txLocks.pop()!();
        },
      } as unknown as PoolClient;
    },
  } as unknown as Pool;

  return { pool, state };
}

function createIsolatedReservePool(options: { failReserveInsert: boolean }) {
  const committed = {
    allocations: [] as any[],
    commissionEntries: [] as any[],
    reserveEntries: [] as any[],
    rolledBack: false,
    committed: false,
    usedSavepoint: false,
  };
  let staged = { allocations: [] as any[], commissionEntries: [] as any[], reserveEntries: [] as any[] };
  const reserveKeys = new Set<string>();

  const pool = {
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () => ({
      query: async (sql: string, params: any[] = []) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (q.includes('SAVEPOINT')) {
          committed.usedSavepoint = true;
        }
        if (q === 'BEGIN') {
          staged = {
            allocations: [...committed.allocations],
            commissionEntries: [...committed.commissionEntries],
            reserveEntries: [...committed.reserveEntries],
          };
          return { rows: [], rowCount: 0 };
        }
        if (q === 'COMMIT') {
          committed.allocations = staged.allocations;
          committed.commissionEntries = staged.commissionEntries;
          committed.reserveEntries = staged.reserveEntries;
          committed.committed = true;
          return { rows: [], rowCount: 0 };
        }
        if (q === 'ROLLBACK') {
          committed.rolledBack = true;
          return { rows: [], rowCount: 0 };
        }
        if (q.startsWith('SELECT * FROM package_purchase_allocations WHERE idempotency_key')) {
          return { rows: [], rowCount: 0 };
        }
        if (q.startsWith('SELECT * FROM accounts WHERE id = $1')) {
          return { rows: [{ id: params[0], user_number: 'ELV-T-1', full_name: 'Buyer', package_category: 'C', status: 'active' }], rowCount: 1 };
        }
        if (q.startsWith('SELECT * FROM matrix_placements')) {
          return {
            rows: [{ account_id: params[2], parent_account_id: null, sponsor_account_id: null, tree_id: params[0], environment: params[1] }],
            rowCount: 1,
          };
        }
        if (q.startsWith('SELECT * FROM matrix_level_rules_config')) {
          return {
            rows: [{ approval_status: 'confirmed', level_rates_bps_jsonb: [500, 1000], tds_rate_bps: 0 }],
            rowCount: 1,
          };
        }
        if (q.startsWith('INSERT INTO package_purchase_allocations')) {
          const row = { id: params[0], allocation_number: params[1], idempotency_key: params[2], environment: params[3], account_id: params[4], tree_id: params[7], package_code: params[8], base_price_paise: params[9], blocked_components_jsonb: [] };
          staged.allocations.push(row);
          return { rows: [row], rowCount: 1 };
        }
        if (q.startsWith('INSERT INTO commission_ledger_entries')) {
          const row = { id: params[0], idempotency_key: params[1], entry_type: params[2], gross_paise: params[10], net_paise: params[13], visibility_status: params[14] };
          staged.commissionEntries.push(row);
          return { rows: [row], rowCount: 1 };
        }
        if (q.startsWith('INSERT INTO company_reserve_ledger')) {
          if (options.failReserveInsert) {
            throw new Error('SIMULATED_RESERVE_DB_FAILURE_SECRET_DETAIL');
          }
          const idemKey = params[6];
          if (!reserveKeys.has(idemKey)) {
            reserveKeys.add(idemKey);
            staged.reserveEntries.push({ id: params[0], idempotency_key: idemKey, amount_paise: params[4] });
          }
          return { rows: [], rowCount: 1 };
        }
        if (q.includes('monthly_gpg_evaluations') || q.includes('premium_qualifications') || q.includes('gpg_renewals')) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => {},
    } as unknown as PoolClient),
  } as unknown as Pool;

  return { pool, committed };
}

function httpJson(
  server: http.Server,
  method: string,
  urlPath: string,
  headers: Record<string, string>,
  body?: unknown
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as { port: number };
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        method,
        path: urlPath,
        headers: {
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload).toString() } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode || 0, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function run() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  };

  // Verify real authoritative gates remain locked
  await check('Authoritative gate constants remain strictly false', () => {
    assert.equal(CURRENT_APPROVAL_GATE_STATE.ownerApproved, false);
    assert.equal(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled, false);
  });

  // --- P003 TESTS ---
  await check('P003.1: ownerApproved=false & realPayoutsEnabled=false block approval & payment + audit logged', async () => {
    const { pool, state } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool);
    const batch = await svc.createBatch({
      environment: 'production',
      monthKey: '2026-12',
      scopeType: 'all_eligible',
      levelRatesBps: [
        { level: 1, rateBps: 500 },
        { level: 2, rateBps: 1000 },
        { level: 3, rateBps: 800 },
        { level: 4, rateBps: 700 },
        { level: 5, rateBps: 600 },
        { level: 6, rateBps: 600 },
      ],
      levelRatesConfirmed: true,
      tdsRateBps: 0,
      tdsConfirmed: true,
      actorId: 'ELEVA-OWNER',
    });
    const appRes = await svc.approveBatch({ batchId: batch.id, actorId: 'ELEVA-OWNER' });
    assert.equal(appRes.ok, false);
    assert.equal(appRes.status, 403);
    assert.equal(appRes.code, 'PAYOUT_GATE_LOCKED');

    const payRes = await svc.recordFinalPayment({
      environment: 'production',
      accountId: 'acc-test-1',
      amountPaise: 1000,
      paymentMethod: 'bank',
      paymentReference: 'REF-BLOCKED-1',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(payRes.ok, false);
    assert.equal(payRes.status, 403);
    assert.equal(payRes.code, 'PAYOUT_GATE_LOCKED');
    assert.equal(state.auditLogs.length, 2);
    assert.equal(state.auditLogs[0].action, 'BATCH_APPROVAL_BLOCKED_BY_GATE');
    assert.equal(state.auditLogs[1].action, 'FINAL_PAYMENT_BLOCKED_BY_GATE');
  });

  await check('P003.2: ownerApproved=true, realPayoutsEnabled=false blocks approval & payment (sandbox)', async () => {
    const { pool } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool, {
      isolatedSandboxGateProvider: () => ({ ownerApproved: true, realPayoutsEnabled: false }),
    });
    const batch = await svc.createBatch({
      environment: 'sandbox',
      monthKey: '2026-12',
      scopeType: 'all_eligible',
      levelRatesBps: [{ level: 1, rateBps: 500 }, { level: 2, rateBps: 1000 }, { level: 3, rateBps: 800 }, { level: 4, rateBps: 700 }, { level: 5, rateBps: 600 }, { level: 6, rateBps: 600 }],
      levelRatesConfirmed: true,
      tdsRateBps: 0,
      tdsConfirmed: true,
      actorId: 'ELEVA-OWNER',
    });
    const appRes = await svc.approveBatch({ batchId: batch.id, actorId: 'ELEVA-OWNER' });
    assert.equal(appRes.ok, false);
    assert.equal(appRes.code, 'PAYOUT_GATE_LOCKED');
    const payRes = await svc.recordFinalPayment({
      environment: 'sandbox',
      accountId: 'acc-test-1',
      amountPaise: 500,
      paymentMethod: 'bank',
      paymentReference: 'REF-SBX-1',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(payRes.ok, false);
    assert.equal(payRes.code, 'PAYOUT_GATE_LOCKED');
  });

  await check('P003.3: ownerApproved=false, realPayoutsEnabled=true blocks approval & payment (sandbox)', async () => {
    const { pool } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool, {
      isolatedSandboxGateProvider: () => ({ ownerApproved: false, realPayoutsEnabled: true }),
    });
    const batch = await svc.createBatch({
      environment: 'sandbox',
      monthKey: '2026-12',
      scopeType: 'all_eligible',
      levelRatesBps: [{ level: 1, rateBps: 500 }, { level: 2, rateBps: 1000 }, { level: 3, rateBps: 800 }, { level: 4, rateBps: 700 }, { level: 5, rateBps: 600 }, { level: 6, rateBps: 600 }],
      levelRatesConfirmed: true,
      tdsRateBps: 0,
      tdsConfirmed: true,
      actorId: 'ELEVA-OWNER',
    });
    assert.equal((await svc.approveBatch({ batchId: batch.id, actorId: 'ELEVA-OWNER' })).code, 'PAYOUT_GATE_LOCKED');
    assert.equal(
      (await svc.recordFinalPayment({ environment: 'sandbox', accountId: 'acc-test-1', amountPaise: 500, paymentMethod: 'bank', paymentReference: 'REF-SBX-2', actorId: 'ELEVA-OWNER' })).code,
      'PAYOUT_GATE_LOCKED'
    );
  });

  await check('P003.4: Both true in isolated sandbox permits sandbox workflow, while production STILL stays locked', async () => {
    const { pool, state } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool, {
      isolatedSandboxGateProvider: () => ({ ownerApproved: true, realPayoutsEnabled: true }),
    });
    const prdBatch = await svc.createBatch({
      environment: 'production',
      monthKey: '2026-12',
      scopeType: 'all_eligible',
      levelRatesBps: [{ level: 1, rateBps: 500 }, { level: 2, rateBps: 1000 }, { level: 3, rateBps: 800 }, { level: 4, rateBps: 700 }, { level: 5, rateBps: 600 }, { level: 6, rateBps: 600 }],
      levelRatesConfirmed: true,
      tdsRateBps: 0,
      tdsConfirmed: true,
      actorId: 'ELEVA-OWNER',
    });
    assert.equal((await svc.approveBatch({ batchId: prdBatch.id, actorId: 'ELEVA-OWNER' })).code, 'PAYOUT_GATE_LOCKED');
    assert.equal(
      (await svc.recordFinalPayment({ environment: 'production', accountId: 'acc-test-1', amountPaise: 100, paymentMethod: 'bank', paymentReference: 'REF-PRD-NEVER', actorId: 'ELEVA-OWNER' })).code,
      'PAYOUT_GATE_LOCKED'
    );

    const sbxBatch = await svc.createBatch({
      environment: 'sandbox',
      monthKey: '2026-12',
      scopeType: 'all_eligible',
      levelRatesBps: [{ level: 1, rateBps: 500 }, { level: 2, rateBps: 1000 }, { level: 3, rateBps: 800 }, { level: 4, rateBps: 700 }, { level: 5, rateBps: 600 }, { level: 6, rateBps: 600 }],
      levelRatesConfirmed: true,
      tdsRateBps: 0,
      tdsConfirmed: true,
      actorId: 'ELEVA-OWNER',
    });
    const approved = await svc.approveBatch({ batchId: sbxBatch.id, actorId: 'ELEVA-OWNER' });
    assert.equal(approved.ok, true);
    assert.equal(state.settlements.length, 0);
  });

  await check('P003.5: HTTP frontend spoofing rejected (400) & unauthorized role blocked (403)', async () => {
    const { pool } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool);
    const makeAccount = (role: 'admin' | 'customer') => ({
      id: role === 'admin' ? 'adm-1' : 'cust-1',
      userNumber: role === 'admin' ? 'ELEVA-OWNER' : 'ELV-C-9999',
      role,
      adminRoleCode: role === 'admin' ? 'super_admin' : null,
      fullName: role === 'admin' ? 'Owner' : 'Customer',
      status: 'active',
      approvalStatus: 'approved',
      packageCategory: 'C',
      pricingCategory: 'cat1',
      paymentVerified: true,
      isArchived: false,
      mustChangePassword: false,
      legacyMigrationRequired: false,
      profileCompleted: true,
    });
    const mockStore: any = {
      findActiveSessionByTokenHash: async (hash: string) => {
        if (hash) {
          return {
            session: { id: 'sess-1', accountId: lastToken === 'admin' ? 'adm-1' : 'cust-1', csrfTokenHash: 'x', expiresAt: new Date(Date.now() + 60000).toISOString(), revokedAt: null },
            account: makeAccount(lastToken === 'admin' ? 'admin' : 'customer'),
          };
        }
        return null;
      },
    };
    let lastToken: 'admin' | 'customer' = 'admin';
    const adminBearer = 'Bearer admin-test-token-0123456789abcdef';
    const custBearer = 'Bearer customer-test-token-0123456789abcdef';
    const app = createServerApp({ store: mockStore, calculationBatchService: svc, cookieSecure: false });
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      lastToken = 'admin';
      const spoofApprove = await httpJson(
        server,
        'POST',
        '/api/admin/calculation-batches/cb-1/approve',
        { Authorization: adminBearer },
        { ownerApproved: true, realPayoutsEnabled: true }
      );
      assert.equal(spoofApprove.status, 400);

      const spoofPay = await httpJson(
        server,
        'POST',
        '/api/admin/settlements/pay',
        { Authorization: adminBearer },
        { accountId: 'acc-1', amountPaise: 100, paymentMethod: 'bank', paymentReference: 'REF-123', ownerApproved: true, realPayoutsEnabled: true }
      );
      assert.equal(spoofPay.status, 400);

      lastToken = 'customer';
      const unauthApprove = await httpJson(server, 'POST', '/api/admin/calculation-batches/cb-1/approve', { Authorization: custBearer }, {});
      assert.equal(unauthApprove.status, 403);
      const unauthPay = await httpJson(
        server,
        'POST',
        '/api/admin/settlements/pay',
        { Authorization: custBearer },
        { accountId: 'acc-1', amountPaise: 100, paymentMethod: 'bank', paymentReference: 'REF-123' }
      );
      assert.equal(unauthPay.status, 403);
    } finally {
      server.close();
    }
  });

  // --- P012 TESTS ---
  await check('P012.1: Deterministic key ignores clock time & identical calls return same batch (replay=true)', async () => {
    const k1 = buildDeterministicBatchIdempotencyKey({ environment: 'production', monthKey: '2026-12', scopeType: 'all_eligible', engineVersion: AUTHORITATIVE_ENGINE_VERSION, configVersion: 'v1', tdsConfirmed: true, tdsRateBps: 0 });
    await new Promise((r) => setTimeout(r, 15));
    const k2 = buildDeterministicBatchIdempotencyKey({ environment: 'production', monthKey: '2026-12', scopeType: 'all_eligible', engineVersion: AUTHORITATIVE_ENGINE_VERSION, configVersion: 'v1', tdsConfirmed: true, tdsRateBps: 0 });
    assert.equal(k1, k2);

    const { pool, state } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool);
    const input = { environment: 'sandbox' as const, monthKey: '2026-12', scopeType: 'all_eligible' as const, configVersion: 'v1', actorId: 'ELEVA-OWNER' };
    const b1 = await svc.createBatch(input);
    const b2 = await svc.createBatch(input);
    assert.equal(b1.id, b2.id);
    assert.equal(b1.idempotentReplay, false);
    assert.equal(b2.idempotentReplay, true);
    assert.equal(state.batches.size, 1);
  });

  await check('P012.2: Concurrent duplicate requests create exactly ONE batch', async () => {
    const { pool, state } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool);
    const input = { environment: 'sandbox' as const, monthKey: '2026-12', scopeType: 'all_eligible' as const, configVersion: 'v1', actorId: 'ELEVA-OWNER' };
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => svc.createBatch(input)));
    assert.equal(state.batches.size, 1);
    const uniqueIds = new Set(results.map((r) => r.id));
    assert.equal(uniqueIds.size, 1);
    assert.equal(results.filter((r) => !r.idempotentReplay).length, 1);
    assert.equal(results.filter((r) => r.idempotentReplay).length, 4);
  });

  await check('P012.3: Different configVersion creates distinct batch while preserving historical batch', async () => {
    const { pool, state } = createIsolatedBatchPool();
    const svc = new CalculationBatchService(pool);
    const b1 = await svc.createBatch({ environment: 'sandbox', monthKey: '2026-12', scopeType: 'all_eligible', configVersion: 'v1', actorId: 'ELEVA-OWNER' });
    const b2 = await svc.createBatch({ environment: 'sandbox', monthKey: '2026-12', scopeType: 'all_eligible', configVersion: 'v2', actorId: 'ELEVA-OWNER' });
    assert.notEqual(b1.id, b2.id);
    assert.notEqual(b1.idempotency_key, b2.idempotency_key);
    assert.equal(state.batches.size, 2);
  });

  await check('P012.4: Failed transaction leaves zero partial batches', async () => {
    const { pool, state } = createIsolatedBatchPool({ failOnInsertBatch: true });
    const svc = new CalculationBatchService(pool);
    await assert.rejects(
      () => svc.createBatch({ environment: 'sandbox', monthKey: '2026-12', scopeType: 'all_eligible', configVersion: 'v1', actorId: 'ELEVA-OWNER' }),
      /SIMULATED_BATCH_INSERT_FAILURE/
    );
    assert.equal(state.batches.size, 0);
    assert.equal(state.pendingIncome.length, 0);
  });

  // --- P014 TESTS ---
  await check('P014.1: Valid reserve insert commits cleanly with zero SAVEPOINT usage', async () => {
    const { pool, committed } = createIsolatedReservePool({ failReserveInsert: false });
    const mat = new PostgresMatrixIntegrationService(pool, async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }, (row) => row as any);
    const res = await mat.postVerifiedPaidPurchase({
      environment: 'sandbox',
      accountId: 'acc-buyer',
      treeId: 'tree-1',
      packageCode: 'C',
      eligibleBvPaise: 1000000,
      paymentVerified: true,
      idempotencyKey: 'idem-res-ok-1',
      monthKey: '2026-12',
      actorId: 'ELEVA-OWNER',
    });
    assert.equal(res.ok, true);
    assert.equal(committed.usedSavepoint, false);
    assert.equal(committed.committed, true);
    assert.equal(committed.allocations.length, 1);
    assert.ok(committed.reserveEntries.length >= 1);
  });

  await check('P014.2: Forced reserve insert failure propagates ReserveLedgerWriteError & rolls back ALL rows', async () => {
    const { pool, committed } = createIsolatedReservePool({ failReserveInsert: true });
    const mat = new PostgresMatrixIntegrationService(pool, async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }, (row) => row as any);
    await assert.rejects(
      () =>
        mat.postVerifiedPaidPurchase({
          environment: 'sandbox',
          accountId: 'acc-buyer',
          treeId: 'tree-1',
          packageCode: 'C',
          eligibleBvPaise: 1000000,
          paymentVerified: true,
          idempotencyKey: 'idem-res-fail-1',
          monthKey: '2026-12',
          actorId: 'ELEVA-OWNER',
        }),
      (err: any) => {
        assert.ok(err instanceof ReserveLedgerWriteError);
        assert.equal(err.code, 'RESERVE_LEDGER_WRITE_FAILED');
        assert.ok(!err.message.includes('SECRET_DETAIL'));
        return true;
      }
    );
    assert.equal(committed.usedSavepoint, false);
    assert.equal(committed.rolledBack, true);
    assert.equal(committed.committed, false);
    assert.equal(committed.allocations.length, 0);
    assert.equal(committed.commissionEntries.length, 0);
    assert.equal(committed.reserveEntries.length, 0);
  });

  // --- P004 STATIC MIGRATION AUDIT CHECK (NOT A LIVE PG TEST) ---
  await check('P004.static: Migration 0015 contains idempotent guards for all 13 immutable tables', () => {
    const sqlPath = path.resolve(process.cwd(), 'drizzle/0015_verified_append_only_triggers.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const tables = [
      'stock_movements',
      'audit_logs',
      'package_limit_events',
      'commission_ledger_entries',
      'company_reserve_ledger',
      'bv_ledger',
      'senior_override_ledger',
      'member_pending_income',
      'member_approved_income',
      'wallet_ledger',
      'token_balance_ledger',
      'withdrawal_settlement_ledger',
      'tax_deduction_ledger',
    ];
    for (const t of tables) assert.ok(sql.includes(`'${t}'`), `Missing immutable table ${t}`);
    assert.ok(sql.includes('BEFORE UPDATE OR DELETE'));
    assert.ok(sql.includes('BEFORE TRUNCATE'));
    assert.ok(sql.includes('DROP TRIGGER IF EXISTS'));
    assert.ok(sql.includes('to_regclass'));
    assert.ok(sql.includes('REVOKE UPDATE, DELETE, TRUNCATE'));
    assert.ok(sql.includes('reversal_of_id'));
  });

  console.log('\nSKIPPED: Live isolated PostgreSQL execution for P004 triggers (no local PostgreSQL server in container; live Cloud SQL untouched).');
  console.log(`\nSUMMARY: ${passed} passed, 0 failed, 1 skipped (real PG trigger execution).`);
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
