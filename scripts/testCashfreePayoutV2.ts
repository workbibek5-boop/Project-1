/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Offline unit & integration test suite for ELEVA TEXTILE PVT LTD
 * Cashfree Payouts V2 Official Provider Integration (Sandbox-First).
 *
 * Uses injectable mock `fetchImpl` and an in-memory PostgreSQL-compatible pool.
 * Zero real network calls, zero real bank transfers, zero fabricated provider claims.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Pool } from 'pg';
import {
  CASHFREE_V2_SANDBOX_BASE_URL,
  CashfreePayoutV2Adapter,
  createCashfreeAdapterFromEnv,
  validateCashfreeEnvConfig,
} from '../src/server/cashfreePayoutV2Adapter.ts';
import {
  mapCashfreeV2Status,
  toCashfreeBeneficiaryId,
  toCashfreeTransferId,
  verifyCashfreeWebhookV2Signature,
} from '../src/server/payoutProviderAdapter.ts';
import { RealPayoutService } from '../src/server/realPayoutService.ts';
import { encryptSensitiveField } from '../src/server/bankCrypto.ts';

function signCashfreeWebhook(rawBody: string, timestamp: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(timestamp + rawBody).digest('base64');
}

function makeTestKey(): Buffer {
  return crypto.createHash('sha256').update('eleva-cashfree-v2-offline-test-key').digest();
}

function createInMemoryPayoutPool() {
  const controls = new Map<string, any>();
  const bankAccounts = new Map<string, any>(); // keyed by account_id
  const instructions = new Map<string, any>(); // keyed by id
  const withdrawals: any[] = [];
  const walletLedger: any[] = [];
  const providerEvents: any[] = [];
  const reconciliationRecords: any[] = [];
  const auditLogs: any[] = [];

  const seenWslKeys = new Set<string>();
  const seenWlKeys = new Set<string>();
  const seenPpeKeys = new Set<string>();

  const runQuery = async (sql: string, params: any[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(s)) return { rows: [], rowCount: 0 };

    // Controls
    if (s.includes('FROM payout_system_controls')) {
      const row = controls.get('emergency_payout_stop');
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO payout_system_controls')) {
      const row = { control_key: 'emergency_payout_stop', is_enabled: params[0], reason: params[1], updated_by: params[2], updated_at: new Date() };
      controls.set('emergency_payout_stop', row);
      return { rows: [row], rowCount: 1 };
    }

    // Bank accounts
    if (s.includes('FROM member_bank_accounts') && s.includes('WHERE account_id =')) {
      const row = bankAccounts.get(params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('FROM member_bank_accounts') && s.includes('WHERE id =')) {
      const row = [...bankAccounts.values()].find((b) => b.id === params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO member_bank_accounts')) {
      const row = {
        id: params[0], account_id: params[1], bank_version: 1, account_holder_name: params[2],
        bank_name: params[3], ifsc_code: params[4], account_number_encrypted: params[5],
        account_number_last4: params[6], account_number_hash: params[7], pan_encrypted: params[8],
        pan_last4: params[9], kyc_status: 'pending', kyc_reference: null,
        verification_status: 'unverified', verification_reference: null, verified_by: null,
        verified_at: null, is_active: true, updated_by: params[10], updated_at: new Date(),
      };
      bankAccounts.set(row.account_id, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE member_bank_accounts SET bank_version =')) {
      const row = bankAccounts.get(params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      Object.assign(row, {
        bank_version: params[1], account_holder_name: params[2], bank_name: params[3],
        ifsc_code: params[4], account_number_encrypted: params[5], account_number_last4: params[6],
        account_number_hash: params[7], pan_encrypted: params[8] ?? row.pan_encrypted,
        pan_last4: params[9] ?? row.pan_last4, verification_status: 'unverified',
        verification_reference: null, verified_by: null, verified_at: null,
        updated_by: params[10], updated_at: new Date(),
      });
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE member_bank_accounts SET verification_status =')) {
      const row = bankAccounts.get(params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      Object.assign(row, {
        verification_status: params[1], verification_reference: params[2], kyc_status: params[3],
        kyc_reference: params[4] ?? row.kyc_reference, verified_by: params[5],
        verified_at: new Date(), updated_by: params[5], updated_at: new Date(),
      });
      return { rows: [{ ...row }], rowCount: 1 };
    }

    // Withdrawals & settlements
    if (s.includes('FROM withdrawal_settlement_ledger WHERE id =')) {
      const row = withdrawals.find((w) => w.id === params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('FROM withdrawal_settlement_ledger WHERE idempotency_key =')) {
      const row = withdrawals.find((w) => w.idempotency_key === params[0]);
      return { rows: row ? [{ id: row.id }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO withdrawal_settlement_ledger') && s.includes("'rejected'")) {
      if (seenWslKeys.has(params[7])) return { rows: [], rowCount: 0 };
      seenWslKeys.add(params[7]);
      withdrawals.push({
        id: params[0], tx_ref: params[1], environment: params[2], account_id: params[3],
        amount_paise: params[4], payment_method: params[5], payment_reference: params[6],
        status: 'rejected', idempotency_key: params[7], reversal_of_id: params[8],
        paid_by: params[9], notes: params[10],
      });
      return { rows: [], rowCount: 1 };
    }
    if (s.startsWith('INSERT INTO withdrawal_settlement_ledger') && s.includes("'settled'")) {
      if (seenWslKeys.has(params[8])) return { rows: [], rowCount: 0 };
      seenWslKeys.add(params[8]);
      withdrawals.push({
        id: params[0], tx_ref: params[1], environment: params[2], account_id: params[3],
        wallet_ledger_id: params[4], amount_paise: params[5], payment_method: params[6],
        payment_reference: params[7], status: 'settled', idempotency_key: params[8],
        reversal_of_id: params[9], paid_by: params[10], notes: params[11],
      });
      return { rows: [], rowCount: 1 };
    }
    if (s.includes('FROM withdrawal_settlement_ledger r')) {
      const [env, acc] = params;
      const open = withdrawals.filter(
        (r) => r.environment === env && r.account_id === acc && r.status === 'requested' &&
          !withdrawals.some((c) => c.reversal_of_id === r.id && ['rejected', 'settled', 'failed', 'reversed'].includes(c.status))
      );
      const sum = open.reduce((a, r) => a + Number(r.amount_paise), 0);
      return { rows: [{ cnt: open.length, reserved_sum: String(sum) }], rowCount: 1 };
    }
    if (s.includes("status = 'settled'") && s.includes('FROM withdrawal_settlement_ledger')) {
      const [env, acc] = params;
      const settled = withdrawals.filter((r) => r.environment === env && r.account_id === acc && r.status === 'settled');
      return { rows: [{ cnt: settled.length, paid_sum: String(settled.reduce((a, r) => a + Number(r.amount_paise), 0)) }], rowCount: 1 };
    }

    // Payable calc support queries
    if (s.includes('FROM member_pending_income')) return { rows: [{ cnt: 0, pending_gross: '0', pending_net: '0', senior_deducted: '0', tax_deducted_in_pending: '0' }], rowCount: 1 };
    if (s.includes('FROM member_approved_income')) return { rows: [{ cnt: 1, approved_net_sum: '100000' }], rowCount: 1 };
    if (s.includes('FROM senior_override_ledger')) return { rows: [{ cnt: 0, senior_earned: '0' }], rowCount: 1 };
    if (s.includes('FROM tax_deduction_ledger')) return { rows: [{ cnt: 0, tds_sum: '0' }], rowCount: 1 };
    if (s.includes('FROM calculation_batches')) return { rows: [], rowCount: 0 };

    // Wallet ledger
    if (s.includes('FROM wallet_ledger') && s.includes('ORDER BY created_at DESC')) {
      const mine = walletLedger.filter((w) => w.environment === params[0] && w.account_id === params[1]);
      const last = mine[mine.length - 1];
      return { rows: last ? [{ balance_after_paise: String(last.balance_after_paise) }] : [], rowCount: last ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO wallet_ledger')) {
      if (seenWlKeys.has(params[6])) return { rows: [], rowCount: 0 };
      seenWlKeys.add(params[6]);
      walletLedger.push({
        id: params[0], tx_ref: params[1], environment: params[2], account_id: params[3],
        entry_direction: 'debit', amount_paise: params[4], balance_after_paise: params[5],
        status: 'posted', idempotency_key: params[6], actor_id: params[7], reason: params[8],
      });
      return { rows: [], rowCount: 1 };
    }

    // Payout instructions
    if (s.includes('FROM payout_instructions WHERE withdrawal_request_id =')) {
      const row = [...instructions.values()].find((p) => p.withdrawal_request_id === params[0]);
      return { rows: row ? [{ id: row.id, instruction_ref: row.instruction_ref }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('FROM payout_instructions WHERE id =') && !s.includes('instruction_ref =')) {
      const row = instructions.get(params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.includes('WHERE id = $1 OR instruction_ref = $1')) {
      const [tid, cfId] = params;
      const row = [...instructions.values()].find(
        (p) => p.id === tid || p.instruction_ref === tid || (cfId && p.provider_txn_id === cfId)
      );
      return { rows: row ? [{ id: row.id }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('SELECT id, instruction_ref FROM payout_instructions')) {
      return { rows: [...instructions.values()].map((p) => ({ id: p.id, instruction_ref: p.instruction_ref })), rowCount: instructions.size };
    }
    if (s.startsWith('SELECT * FROM payout_instructions WHERE environment =')) {
      const rows = [...instructions.values()].filter((p) => p.environment === params[0]).map((p) => ({ ...p }));
      return { rows, rowCount: rows.length };
    }
    if (s.startsWith('INSERT INTO payout_instructions')) {
      const row = {
        id: params[0], instruction_ref: params[1], environment: params[2], withdrawal_request_id: params[3],
        account_id: params[4], bank_account_id: params[5], bank_version: params[6],
        gross_amount_paise: params[7], tds_amount_paise: params[8], deductions_amount_paise: 0,
        net_payout_paise: params[9], payment_method: params[10], provider_name: params[11],
        idempotency_key: params[12], maker_id: params[13], checker_id: null,
        compliance_status: params[14], compliance_reason: params[15], status: 'pending_checker',
        provider_txn_id: null, wallet_debit_ledger_id: null, settlement_ledger_id: null,
        reservation_released_at: null, failure_reason: null, updated_at: new Date(),
      };
      instructions.set(row.id, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE payout_instructions SET checker_id =')) {
      const row = instructions.get(params[0]);
      Object.assign(row, { checker_id: params[1], checker_approved_at: new Date(), status: 'approved', updated_at: new Date() });
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith("UPDATE payout_instructions SET status = 'processing'")) {
      const row = instructions.get(params[0]);
      row.status = 'processing';
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE payout_instructions SET reservation_released_at =')) {
      const row = instructions.get(params[0]);
      row.reservation_released_at = new Date();
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith("UPDATE payout_instructions SET status = 'succeeded'")) {
      const row = instructions.get(params[0]);
      Object.assign(row, {
        status: 'succeeded', provider_txn_id: params[1], wallet_debit_ledger_id: params[2],
        settlement_ledger_id: params[3], updated_at: new Date(),
      });
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (s.startsWith('UPDATE payout_instructions SET status = $2')) {
      const row = instructions.get(params[0]);
      Object.assign(row, {
        status: params[1],
        provider_txn_id: params[2] ?? row.provider_txn_id,
        failure_reason: params[3],
        updated_at: new Date(),
      });
      return { rows: [{ ...row }], rowCount: 1 };
    }

    // Provider events
    if (s.includes('FROM payout_provider_events WHERE provider_name =')) {
      const row = providerEvents.find((e) => e.provider_name === params[0] && e.provider_event_id === params[1]);
      return { rows: row ? [{ id: row.id, processing_outcome: row.processing_outcome }] : [], rowCount: row ? 1 : 0 };
    }
    if (s.startsWith('INSERT INTO payout_provider_events')) {
      const hasNullInst = s.includes(', NULL,');
      const providerName = params[1];
      const eventId = params[2];
      const key = `${providerName}::${eventId}`;
      if (seenPpeKeys.has(key)) return { rows: [], rowCount: 0 };
      seenPpeKeys.add(key);
      providerEvents.push({
        id: params[0],
        provider_name: providerName,
        provider_event_id: eventId,
        instruction_id: hasNullInst ? null : params[3],
        event_type: hasNullInst ? params[3] : params[4],
        payload_sha256: hasNullInst ? params[4] : params[5],
        processing_outcome: hasNullInst ? (s.includes("'instruction_not_found'") ? 'instruction_not_found' : params[6]) : params[7],
      });
      return { rows: [], rowCount: 1 };
    }

    // Audit & reconciliation
    if (s.startsWith('INSERT INTO audit_logs')) {
      auditLogs.push({ sql: s, params });
      return { rows: [], rowCount: 1 };
    }
    if (s.startsWith('INSERT INTO payout_reconciliation_records')) {
      reconciliationRecords.push({ id: params[0], instruction_id: params[3], match_status: params[11], exception_reason: params[12] });
      return { rows: [], rowCount: 1 };
    }
    if (s.includes('FROM payout_instructions WHERE environment = $1 AND created_at >=')) {
      const rows = [...instructions.values()].filter((p) => p.environment === params[0]).map((p) => ({ ...p }));
      return { rows, rowCount: rows.length };
    }
    if (s.includes('FROM information_schema.tables')) {
      return { rows: (params[0] || []).map((t: string) => ({ table_name: t })), rowCount: (params[0] || []).length };
    }
    if (s.includes('FROM pg_trigger')) {
      return { rows: [{ cnt: 26 }], rowCount: 1 };
    }
    if (s.includes("FROM payout_reconciliation_records WHERE environment = $1 AND match_status LIKE 'exception_%'")) {
      const cnt = reconciliationRecords.filter((r) => String(r.match_status || '').startsWith('exception_')).length;
      return { rows: [{ cnt }], rowCount: 1 };
    }
    if (s.includes('FROM member_bank_accounts WHERE is_active = true')) {
      const rows = [...bankAccounts.values()].map((b) => ({ ...b }));
      return { rows, rowCount: rows.length };
    }
    if (s.includes('FROM payout_instructions pi LEFT JOIN member_bank_accounts mba')) {
      const rows = [...instructions.values()].filter((p) => p.environment === params[0]).map((p) => {
        const b = [...bankAccounts.values()].find((x) => x.account_id === p.account_id);
        return { ...p, account_number_last4: b?.account_number_last4 || null, ifsc_code: b?.ifsc_code || null, bank_name: b?.bank_name || null, account_holder_name: b?.account_holder_name || null, verification_status: b?.verification_status || null, kyc_status: b?.kyc_status || null };
      });
      return { rows, rowCount: rows.length };
    }
    if (s.includes('FROM payout_instructions WHERE environment = $1 AND account_id = $2')) {
      const rows = [...instructions.values()].filter((p) => p.environment === params[0] && p.account_id === params[1]);
      return { rows, rowCount: rows.length };
    }
    if (s.includes('FROM withdrawal_settlement_ledger w LEFT JOIN payout_instructions pi')) {
      const rows = withdrawals.filter((w) => w.environment === params[0]).map((w) => ({ ...w }));
      return { rows, rowCount: rows.length };
    }

    throw new Error(`Unhandled mock SQL: ${s}`);
  };

  const pool = {
    query: runQuery,
    connect: async () => ({ query: runQuery, release: () => {} }),
  } as unknown as Pool;

  return { pool, controls, bankAccounts, instructions, withdrawals, walletLedger, providerEvents, reconciliationRecords, auditLogs };
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`  PASS ${passed}. ${name}`);
  };

  const encKey = makeTestKey();
  const activeSecret = 'cf_webhook_active_secret_sandbox_123';
  const prevSecret = 'cf_webhook_previous_secret_sandbox_456';

  console.log('Running Cashfree Payouts V2 Offline Sandbox Verification Suite...');

  // 1. Env config validation & fail-closed unconfigured adapter
  await test('Env validation defaults to sandbox and fails closed when credentials missing', () => {
    const res = validateCashfreeEnvConfig({});
    assert.equal(res.valid, false);
    assert.equal(res.env, 'sandbox');
    assert.deepEqual(res.missing, ['CASHFREE_CLIENT_ID', 'CASHFREE_CLIENT_SECRET']);
    const adapter = createCashfreeAdapterFromEnv({});
    assert.equal(adapter.isConfigured(), false);
    assert.equal(adapter.mode, 'unconfigured');
    const badEnv = validateCashfreeEnvConfig({ CASHFREE_PAYOUT_ENV: 'staging', CASHFREE_CLIENT_ID: 'a', CASHFREE_CLIENT_SECRET: 'b', CASHFREE_API_VERSION: 'bad' });
    assert.equal(badEnv.valid, false);
    assert.equal(badEnv.errors.length, 2);
  });

  // 2. Auth headers, sandbox base URL, 401 failure
  await test('Official V2 auth headers (x-client-id, x-client-secret, x-api-version: 2024-01-01) & 401 handling', async () => {
    const seen: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox',
      clientId: 'TEST_CID',
      clientSecret: 'TEST_CSEC',
      apiVersion: '2024-01-01',
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        seen.push({ url: String(url), method: String(init?.method || 'GET'), headers: (init?.headers || {}) as Record<string, string> });
        return new Response(JSON.stringify({ code: 'authentication_failed', message: 'Invalid credentials' }), { status: 401 });
      }) as typeof fetch,
    });
    const r = await adapter.initiateTransfer({
      instructionRef: 'PI-SBX-AUTH01',
      idempotencyKey: 'k1',
      environment: 'sandbox',
      amountPaise: 50000,
      currency: 'INR',
      method: 'imps',
      beneficiaryId: toCashfreeBeneficiaryId('ELV-C-0001', 1),
      beneficiary: { accountHolderName: 'Test', bankName: 'HDFC', ifscCode: 'HDFC0001234', accountNumberMasked: 'XXXXXX1234' },
      narration: 'ELEVA payout',
    });
    assert.equal(seen[0].url, `${CASHFREE_V2_SANDBOX_BASE_URL}/transfers`);
    assert.equal(seen[0].headers['x-client-id'], 'TEST_CID');
    assert.equal(seen[0].headers['x-client-secret'], 'TEST_CSEC');
    assert.equal(seen[0].headers['x-api-version'], '2024-01-01');
    assert.equal(r.status, 'failed');
    assert.equal(r.confirmedByProvider, false);
  });

  // 3. Environment mismatch hard-block
  await test('Sandbox adapter hard-blocks production transfer requests', async () => {
    let called = false;
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
      fetchImpl: (async () => { called = true; return new Response('{}', { status: 200 }); }) as typeof fetch,
    });
    const r = await adapter.initiateTransfer({
      instructionRef: 'PI-PRD-BLOCK1', idempotencyKey: 'k', environment: 'production',
      amountPaise: 10000, currency: 'INR', method: 'imps',
      beneficiary: { accountHolderName: 'T', bankName: 'B', ifscCode: 'HDFC0001234', accountNumberMasked: 'XXXXXX1234' },
      narration: 'blocked',
    });
    assert.equal(called, false);
    assert.equal(r.rawStatusCode, 'ENV_MISMATCH_BLOCKED');
    assert.equal(r.status, 'unconfigured');
  });

  // 4. Beneficiary GET 404 -> POST /beneficiary -> POST /transfers (RECEIVED != SUCCESS)
  await test('Beneficiary 404 triggers POST /beneficiary; transfer RECEIVED stays pending (never confirmed)', async () => {
    const calls: string[] = [];
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        const m = String(init?.method || 'GET');
        calls.push(`${m} ${u.replace(CASHFREE_V2_SANDBOX_BASE_URL, '')}`);
        if (m === 'GET' && u.includes('/beneficiary')) return new Response('{}', { status: 404 });
        if (m === 'POST' && u.includes('/beneficiary')) return new Response(JSON.stringify({ beneficiary_id: 'ELV_C_0001_v1' }), { status: 200 });
        if (m === 'POST' && u.includes('/transfers')) return new Response(JSON.stringify({ transfer_id: 'PI_SBX_RCV01', cf_transfer_id: 'CF9001', status: 'RECEIVED' }), { status: 200 });
        return new Response('{}', { status: 404 });
      }) as typeof fetch,
    });
    const r = await adapter.initiateTransfer({
      instructionRef: 'PI-SBX-RCV01', idempotencyKey: 'k', environment: 'sandbox',
      amountPaise: 25000, currency: 'INR', method: 'imps',
      beneficiaryId: toCashfreeBeneficiaryId('ELV-C-0001', 1),
      beneficiary: { accountHolderName: 'Member A', bankName: 'HDFC', ifscCode: 'HDFC0001234', accountNumberMasked: 'XXXXXX7890', accountNumberPlaintext: '1234567890' },
      narration: 'ELEVA payout',
    });
    assert.deepEqual(calls, ['GET /beneficiary?beneficiary_id=ELV-C-0001_v1', 'POST /beneficiary', 'POST /transfers']);
    assert.equal(r.status, 'pending');
    assert.equal(r.normalizedStatus, 'PENDING');
    assert.equal(r.confirmedByProvider, false);
  });

  // 5. Status mapping strictness (SENT_TO_BENEFICIARY, APPROVAL_PENDING, QUEUED, REJECTED, UNKNOWN)
  await test('Status mapping never treats SENT_TO_BENEFICIARY / RECEIVED / APPROVAL_PENDING / QUEUED as SUCCESS', () => {
    assert.equal(mapCashfreeV2Status('SUCCESS', 'SENT_TO_BENEFICIARY').internal, 'pending');
    assert.equal(mapCashfreeV2Status('RECEIVED').internal, 'pending');
    assert.equal(mapCashfreeV2Status('APPROVAL_PENDING').internal, 'pending');
    assert.equal(mapCashfreeV2Status('QUEUED').internal, 'pending');
    assert.equal(mapCashfreeV2Status('CREATED').normalized, 'CREATED');
    assert.equal(mapCashfreeV2Status('SUCCESS', 'COMPLETED').internal, 'succeeded');
    assert.equal(mapCashfreeV2Status('FAILED').internal, 'failed');
    assert.equal(mapCashfreeV2Status('REVERSED').internal, 'reversed');
    assert.equal(mapCashfreeV2Status('REJECTED').internal, 'rejected');
    assert.equal(mapCashfreeV2Status('WEIRD_NEW_STATE').normalized, 'UNKNOWN');
    assert.equal(mapCashfreeV2Status('WEIRD_NEW_STATE').internal, 'timeout');
    assert.equal(toCashfreeTransferId('PI-SBX-1234ABCD'), 'PI_SBX_1234ABCD');
  });

  // 6. Timeout -> status-first GET /transfers (no blind POST retry)
  await test('Timeout on POST /transfers triggers GET /transfers status check without duplicate POST', async () => {
    const calls: string[] = [];
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const m = String(init?.method || 'GET');
        calls.push(m);
        if (m === 'POST') throw new DOMException('aborted', 'AbortError');
        return new Response(JSON.stringify({ transfer_id: 'PI_SBX_TMO01', cf_transfer_id: 'CF9002', status: 'APPROVAL_PENDING' }), { status: 200 });
      }) as typeof fetch,
    });
    const r = await adapter.initiateTransfer({
      instructionRef: 'PI-SBX-TMO01', idempotencyKey: 'k', environment: 'sandbox',
      amountPaise: 10000, currency: 'INR', method: 'neft',
      beneficiary: { accountHolderName: 'A', bankName: 'B', ifscCode: 'HDFC0001234', accountNumberMasked: 'XXXXXX1234' },
      narration: 'timeout test',
    });
    assert.deepEqual(calls, ['POST', 'GET']);
    assert.equal(r.status, 'pending');
    assert.equal(r.providerTxnId, 'CF9002');
    assert.equal(r.confirmedByProvider, false);
  });

  // 7. 5XX & 409 duplicate transfer_id -> GET /transfers status check
  await test('HTTP 503 and HTTP 409 query GET /transfers instead of blind POST retry', async () => {
    for (const statusCode of [503, 409]) {
      const calls: string[] = [];
      const adapter = new CashfreePayoutV2Adapter({
        env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
        fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
          const m = String(init?.method || 'GET');
          calls.push(m);
          if (m === 'POST') return new Response(JSON.stringify({ code: `HTTP_${statusCode}` }), { status: statusCode });
          return new Response(JSON.stringify({ transfer_id: 'PI_SBX_DUP', cf_transfer_id: 'CF9003', status: 'SUCCESS', status_code: 'COMPLETED', transfer_utr: 'UTR12345' }), { status: 200 });
        }) as typeof fetch,
      });
      const r = await adapter.initiateTransfer({
        instructionRef: 'PI-SBX-DUP', idempotencyKey: 'k', environment: 'sandbox',
        amountPaise: 10000, currency: 'INR', method: 'imps',
        beneficiary: { accountHolderName: 'A', bankName: 'B', ifscCode: 'HDFC0001234', accountNumberMasked: 'XXXXXX1234' },
        narration: 'dup test',
      });
      assert.deepEqual(calls, ['POST', 'GET']);
      assert.equal(r.status, 'succeeded');
      assert.equal(r.utr, 'UTR12345');
      assert.equal(r.confirmedByProvider, true);
    }
  });

  // 8. Webhook V2 signature verification: active, previous rotation, invalid, expired replay
  await test('Webhook V2 Base64 HMAC-SHA256 supports active secret, previous secret rotation, rejects invalid & expired', () => {
    const raw = JSON.stringify({ type: 'LOW_BALANCE_ALERT', event_time: '2026-12-28T00:00:00Z', data: { current_balance: 10 } });
    const nowTs = String(Date.now());
    const sigActive = signCashfreeWebhook(raw, nowTs, activeSecret);
    const sigPrev = signCashfreeWebhook(raw, nowTs, prevSecret);

    assert.equal(verifyCashfreeWebhookV2Signature({ rawBody: raw, timestampHeader: nowTs, signatureHeader: sigActive, activeSecret, previousSecret: prevSecret, toleranceSeconds: 300 }).matchedSecret, 'active');
    assert.equal(verifyCashfreeWebhookV2Signature({ rawBody: raw, timestampHeader: nowTs, signatureHeader: sigPrev, activeSecret, previousSecret: prevSecret, toleranceSeconds: 300 }).matchedSecret, 'previous');
    assert.equal(verifyCashfreeWebhookV2Signature({ rawBody: raw + ' ', timestampHeader: nowTs, signatureHeader: sigActive, activeSecret, previousSecret: prevSecret }).valid, false);
    assert.equal(verifyCashfreeWebhookV2Signature({ rawBody: raw, timestampHeader: '1600000000000', signatureHeader: signCashfreeWebhook(raw, '1600000000000', activeSecret), activeSecret, toleranceSeconds: 300 }).reason, 'WEBHOOK_TIMESTAMP_OUT_OF_RANGE');
  });

  // Helper to seed an approved sandbox instruction end-to-end
  async function setupApprovedInstruction(db: ReturnType<typeof createInMemoryPayoutPool>, svc: RealPayoutService, wId: string, acctId = 'ELV-C-1001') {
    db.bankAccounts.set(acctId, {
      id: `mba_${acctId}`, account_id: acctId, bank_version: 1, account_holder_name: 'Member One',
      bank_name: 'HDFC Bank', ifsc_code: 'HDFC0001234',
      account_number_encrypted: encryptSensitiveField('123456789012', encKey),
      account_number_last4: '9012', account_number_hash: 'hash', pan_encrypted: null, pan_last4: '123F',
      kyc_status: 'verified', kyc_reference: 'KYC-1', verification_status: 'verified',
      verification_reference: 'PENNY-1', verified_by: 'ELEVA-CHECKER', verified_at: new Date(),
      is_active: true, updated_by: 'ELEVA-CHECKER', updated_at: new Date(),
    });
    db.withdrawals.push({
      id: wId, tx_ref: `W-${wId}`, environment: 'sandbox', account_id: acctId,
      amount_paise: '50000', payment_method: 'imps', status: 'requested',
      idempotency_key: `key_${wId}`, reversal_of_id: null,
    });
    const sub = await svc.submitPayoutInstruction({ withdrawalRequestId: wId, makerId: 'ELEVA-MAKER' });
    assert.equal(sub.ok, true);
    const app = await svc.approvePayoutInstructionChecker({ instructionId: sub.instruction.id, checkerId: 'ELEVA-CHECKER' });
    assert.equal(app.ok, true);
    return app.instruction;
  }

  // 9. End-to-end dispatch + all 8 Cashfree V2 webhook events + duplicate replay
  await test('End-to-end RealPayoutService handles all 8 Cashfree V2 webhooks, duplicate replay, UTR, and out-of-order guard', async () => {
    const db = createInMemoryPayoutPool();
    let transferCall = 0;
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'cid', clientSecret: 'csec', apiVersion: '2024-01-01',
      webhookSecret: activeSecret, webhookSecretPrevious: prevSecret,
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        const m = String(init?.method || 'GET');
        if (m === 'GET' && u.includes('/beneficiary')) return new Response(JSON.stringify({ beneficiary_id: 'ELV-C-1001_v1' }), { status: 200 });
        transferCall++;
        return new Response(JSON.stringify({ transfer_id: JSON.parse(String(init?.body || '{}')).transfer_id, cf_transfer_id: `CF_TXN_${transferCall}`, status: 'RECEIVED' }), { status: 200 });
      }) as typeof fetch,
    });
    const svc = new RealPayoutService(db.pool, {
      providerAdapter: adapter,
      encryptionKeyOverride: encKey,
      isolatedSandboxGateProvider: () => ({ ownerApproved: true, realPayoutsEnabled: true }),
      approvedTdsConfig: { section: 'TEST_ONLY', rateBps: 0, approvedByOwner: true },
    });

    const pi1 = await setupApprovedInstruction(db, svc, 'wreq-cf-001');
    const disp1 = await svc.dispatchPayoutToProvider({ instructionId: pi1.id, actorId: 'ELEVA-OWNER' });
    assert.equal(disp1.ok, true);
    assert.equal(disp1.status, 202); // RECEIVED must NOT mark paid!
    assert.equal(db.instructions.get(pi1.id).status, 'pending_confirmation');
    assert.equal(db.walletLedger.length, 0);

    const sendWh = async (payloadObj: Record<string, any>, secret = activeSecret) => {
      const raw = JSON.stringify(payloadObj);
      const ts = String(Date.now());
      return svc.processProviderWebhook({
        providerName: 'cashfree_payouts_v2',
        rawBody: raw,
        signatureHeader: signCashfreeWebhook(raw, ts, secret),
        timestampHeader: ts,
      });
    };

    const cfTransferId = toCashfreeTransferId(pi1.instruction_ref);

    // Event 1: TRANSFER_ACKNOWLEDGED -> stays pending_confirmation
    const evAck = await sendWh({ type: 'TRANSFER_ACKNOWLEDGED', event_time: '2026-12-28T01:00:00Z', data: { transfer_id: cfTransferId, cf_transfer_id: 'CF_TXN_1' } });
    assert.equal(evAck.ok, true);
    assert.equal(db.instructions.get(pi1.id).status, 'pending_confirmation');
    assert.equal(db.walletLedger.length, 0);

    // Event 2a: TRANSFER_SUCCESS with SENT_TO_BENEFICIARY -> stays pending_confirmation!
    const evSent = await sendWh({ type: 'TRANSFER_SUCCESS', event_time: '2026-12-28T01:01:00Z', data: { transfer_id: cfTransferId, cf_transfer_id: 'CF_TXN_1', status: 'SUCCESS', status_code: 'SENT_TO_BENEFICIARY' } });
    assert.equal(evSent.ok, true);
    assert.equal(db.instructions.get(pi1.id).status, 'pending_confirmation');
    assert.equal(db.walletLedger.length, 0);

    // Event 2b: TRANSFER_SUCCESS (final credit) via previous secret -> settles once with UTR
    const finalPayload = { type: 'TRANSFER_SUCCESS', event_time: '2026-12-28T01:02:00Z', data: { transfer_id: cfTransferId, cf_transfer_id: 'CF_TXN_1', status: 'SUCCESS', status_code: 'COMPLETED', transfer_utr: 'UTR998877' } };
    const evOk = await sendWh(finalPayload, prevSecret);
    assert.equal(evOk.ok, true);
    assert.equal(db.instructions.get(pi1.id).status, 'succeeded');
    assert.equal(db.walletLedger.length, 1);
    const settledRow = db.withdrawals.find((w) => w.status === 'settled');
    assert.ok(settledRow.notes.includes('UTR998877'));

    // Duplicate replay -> ignored idempotently
    const evDup = await sendWh(finalPayload);
    assert.equal(evDup.ok, true);
    assert.equal((evDup as any).duplicate, true);
    assert.equal(db.walletLedger.length, 1);

    // Event 3: Out-of-order CREDIT_CONFIRMATION & late TRANSFER_ACKNOWLEDGED -> NEVER double-debit or downgrade!
    const evCredit = await sendWh({ type: 'CREDIT_CONFIRMATION', event_time: '2026-12-28T01:03:00Z', data: { transfer_id: cfTransferId, cf_transfer_id: 'CF_TXN_1', transfer_utr: 'UTR998877' } });
    assert.equal(evCredit.ok, true);
    assert.equal(db.walletLedger.length, 1);
    await sendWh({ type: 'TRANSFER_ACKNOWLEDGED', event_time: '2026-12-28T01:04:00Z', data: { transfer_id: cfTransferId, cf_transfer_id: 'CF_TXN_1' } });
    assert.equal(db.instructions.get(pi1.id).status, 'succeeded');

    // Event 4: TRANSFER_FAILED -> failed + release reservation ONCE
    const pi2 = await setupApprovedInstruction(db, svc, 'wreq-cf-002', 'ELV-C-1002');
    await svc.dispatchPayoutToProvider({ instructionId: pi2.id, actorId: 'ELEVA-OWNER' });
    await sendWh({ type: 'TRANSFER_FAILED', event_time: '2026-12-28T01:05:00Z', data: { transfer_id: toCashfreeTransferId(pi2.instruction_ref), cf_transfer_id: 'CF_TXN_2', status_code: 'BANK_DOWN' } });
    assert.equal(db.instructions.get(pi2.id).status, 'failed');
    assert.equal(db.withdrawals.filter((w) => w.reversal_of_id === 'wreq-cf-002' && w.status === 'rejected').length, 1);

    // Event 5: TRANSFER_REJECTED -> rejected + release reservation ONCE
    const pi3 = await setupApprovedInstruction(db, svc, 'wreq-cf-003', 'ELV-C-1003');
    await svc.dispatchPayoutToProvider({ instructionId: pi3.id, actorId: 'ELEVA-OWNER' });
    await sendWh({ type: 'TRANSFER_REJECTED', event_time: '2026-12-28T01:06:00Z', data: { transfer_id: toCashfreeTransferId(pi3.instruction_ref), cf_transfer_id: 'CF_TXN_3', status_code: 'INVALID_IFSC' } });
    assert.equal(db.instructions.get(pi3.id).status, 'rejected');
    assert.equal(db.withdrawals.filter((w) => w.reversal_of_id === 'wreq-cf-003' && w.status === 'rejected').length, 1);

    // Event 6: TRANSFER_REVERSED (sent twice) -> reversed + single reservation release
    const pi4 = await setupApprovedInstruction(db, svc, 'wreq-cf-004', 'ELV-C-1004');
    await svc.dispatchPayoutToProvider({ instructionId: pi4.id, actorId: 'ELEVA-OWNER' });
    await sendWh({ type: 'TRANSFER_REVERSED', event_time: '2026-12-28T01:07:00Z', data: { transfer_id: toCashfreeTransferId(pi4.instruction_ref), cf_transfer_id: 'CF_TXN_4', status_code: 'NPCI_REVERSAL' } });
    await sendWh({ type: 'TRANSFER_REVERSED', event_time: '2026-12-28T01:08:00Z', data: { transfer_id: toCashfreeTransferId(pi4.instruction_ref), cf_transfer_id: 'CF_TXN_4', status_code: 'NPCI_REVERSAL' } });
    assert.equal(db.instructions.get(pi4.id).status, 'reversed');
    assert.equal(db.withdrawals.filter((w) => w.reversal_of_id === 'wreq-cf-004' && w.status === 'rejected').length, 1);

    // Event 7 & 8: BULK_TRANSFER_REJECTED & LOW_BALANCE_ALERT -> 200 OK + audit logged
    const evBulk = await sendWh({ type: 'BULK_TRANSFER_REJECTED', event_time: '2026-12-28T01:09:00Z', data: { batch_transfer_id: 'BATCH_01', reason: 'Insufficient balance' } });
    const evLow = await sendWh({ type: 'LOW_BALANCE_ALERT', event_time: '2026-12-28T01:10:00Z', data: { current_balance: 500 } });
    assert.equal(evBulk.ok, true);
    assert.equal(evLow.ok, true);
    assert.ok(db.auditLogs.some((a) => a.sql.includes('PAYOUT_PROVIDER_ALERT')));

    // Invalid webhook signature -> 401
    const badWh = await svc.processProviderWebhook({
      providerName: 'cashfree_payouts_v2',
      rawBody: JSON.stringify(finalPayload),
      signatureHeader: 'aW52YWxpZA==',
      timestampHeader: String(Date.now()),
    });
    assert.equal(badWh.ok, false);
    assert.equal(badWh.status, 401);

    // Reconciliation verifies all 4 instructions (1 succeeded, 1 failed, 1 rejected, 1 reversed)
    const rec = await svc.reconcilePayoutLifecycle({
      environment: 'sandbox',
      actorId: 'ELEVA-OWNER',
      settlementReportRows: [{ providerTxnId: 'CF_TXN_1', settledAmountPaise: 50000, status: 'SUCCESS' }],
    });
    assert.equal(rec.totalChecked, 4);
    assert.equal(rec.matchedCount, 4);
    assert.equal(rec.exceptionCount, 0);
  });

  // 10. Maker-checker rejection, bank-version change guard, emergency stop, production lock
  await test('Maker-checker self-approval, bank-version change guard, emergency stop, and production lock enforce fail-closed safety', async () => {
    const db = createInMemoryPayoutPool();
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
      fetchImpl: (async () => new Response('{}', { status: 200 })) as typeof fetch,
    });
    const svc = new RealPayoutService(db.pool, {
      providerAdapter: adapter,
      encryptionKeyOverride: encKey,
      isolatedSandboxGateProvider: () => ({ ownerApproved: true, realPayoutsEnabled: true }),
      approvedTdsConfig: { section: 'TEST_ONLY', rateBps: 0, approvedByOwner: true },
    });

    const acctId = 'ELV-C-GUARD';
    await svc.upsertMemberBankAccount({
      accountId: acctId, accountHolderName: 'Guard Member', bankName: 'SBI',
      ifscCode: 'SBIN0001234', accountNumber: '111122223333', pan: 'ABCDE1234F',
      actorId: acctId, actorRole: 'customer',
    });
    await svc.verifyMemberBankAccount({
      accountId: acctId, verificationStatus: 'verified', verificationReference: 'REF-100',
      kycStatus: 'verified', actorId: 'ELEVA-CHECKER',
    });
    db.withdrawals.push({
      id: 'wreq-guard-1', tx_ref: 'W-G1', environment: 'sandbox', account_id: acctId,
      amount_paise: '30000', payment_method: 'imps', status: 'requested',
      idempotency_key: 'kg1', reversal_of_id: null,
    });

    const sub = await svc.submitPayoutInstruction({ withdrawalRequestId: 'wreq-guard-1', makerId: 'ELEVA-MAKER' });
    assert.equal(sub.ok, true);

    // Self-approval blocked
    const selfApp = await svc.approvePayoutInstructionChecker({ instructionId: sub.instruction.id, checkerId: 'ELEVA-MAKER' });
    assert.equal(selfApp.ok, false);
    assert.equal(selfApp.code, 'SELF_APPROVAL_FORBIDDEN');

    // Bank version bump after instruction creation blocks approval
    await svc.upsertMemberBankAccount({
      accountId: acctId, accountHolderName: 'Guard Member', bankName: 'ICICI',
      ifscCode: 'ICIC0001234', accountNumber: '999988887777', pan: 'ABCDE1234F',
      actorId: acctId, actorRole: 'customer',
    });
    const staleApp = await svc.approvePayoutInstructionChecker({ instructionId: sub.instruction.id, checkerId: 'ELEVA-CHECKER' });
    assert.equal(staleApp.ok, false);
    assert.equal(staleApp.code, 'BANK_CHANGED_REVERIFICATION_REQUIRED');

    // Re-verify + emergency stop blocks dispatch
    await svc.toggleEmergencyPayoutStop({ enabled: true, reason: 'Owner drill suspension', actorId: 'ELEVA-OWNER' });
    const stopped = await svc.dispatchPayoutToProvider({ instructionId: sub.instruction.id, actorId: 'ELEVA-OWNER' });
    assert.equal(stopped.ok, false);
    assert.equal(stopped.code, 'EMERGENCY_PAYOUT_STOP_ACTIVE');

    // Production gate remains strictly locked even if sandbox override is true
    await svc.toggleEmergencyPayoutStop({ enabled: false, reason: 'Drill complete', actorId: 'ELEVA-OWNER' });
    db.instructions.get(sub.instruction.id).environment = 'production';
    db.instructions.get(sub.instruction.id).status = 'approved';
    db.instructions.get(sub.instruction.id).checker_id = 'ELEVA-CHECKER';
    const prodBlocked = await svc.dispatchPayoutToProvider({ instructionId: sub.instruction.id, actorId: 'ELEVA-OWNER' });
    assert.equal(prodBlocked.ok, false);
    assert.equal(prodBlocked.code, 'PAYOUT_GATE_LOCKED');
  });

  // 11. Daily payout report & production readiness report (fail-closed)
  await test('Daily payout report & production readiness report compute accurate totals and report true blockers honestly', async () => {
    const db = createInMemoryPayoutPool();
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
      fetchImpl: (async () => new Response('{}', { status: 200 })) as typeof fetch,
    });
    const svc = new RealPayoutService(db.pool, {
      providerAdapter: adapter,
      encryptionKeyOverride: encKey,
      isolatedSandboxGateProvider: () => ({ ownerApproved: true, realPayoutsEnabled: true }),
      approvedTdsConfig: null, // Unapproved TDS -> compliance_hold
    });
    db.instructions.set('pi-d1', {
      id: 'pi-d1', instruction_ref: 'PI-D1', environment: 'sandbox', account_id: 'ELV-C-1',
      status: 'succeeded', compliance_status: 'clear', gross_amount_paise: '100000',
      tds_amount_paise: '10000', net_payout_paise: '90000', reservation_released_at: null,
    });
    db.instructions.set('pi-d2', {
      id: 'pi-d2', instruction_ref: 'PI-D2', environment: 'sandbox', account_id: 'ELV-C-2',
      status: 'pending_checker', compliance_status: 'compliance_hold', gross_amount_paise: '50000',
      tds_amount_paise: '0', net_payout_paise: '50000', reservation_released_at: null,
    });
    db.instructions.set('pi-d3', {
      id: 'pi-d3', instruction_ref: 'PI-D3', environment: 'sandbox', account_id: 'ELV-C-3',
      status: 'failed', compliance_status: 'clear', gross_amount_paise: '20000',
      tds_amount_paise: '0', net_payout_paise: '20000', reservation_released_at: null,
    });

    const daily = await svc.getDailyPayoutReport({ environment: 'sandbox', dateIso: '2026-12-28' });
    assert.equal(daily.totalInstructions, 3);
    assert.equal(daily.totalGrossPaise, 170000);
    assert.equal(daily.totalTdsPaise, 10000);
    assert.equal(daily.totalNetDisbursedPaise, 90000);
    assert.equal(daily.complianceHoldCount, 1);
    assert.equal(daily.unreleasedFailureCount, 1);
    assert.equal(daily.realPayoutsEnabled, false);

    const readiness = await svc.getProductionReadinessReport('production');
    assert.equal(readiness.readyForRealPayouts, false);
    assert.equal(readiness.ownerApproved, false);
    assert.equal(readiness.realPayoutsEnabled, false);
    assert.equal(readiness.migrationStatus.migration0015TriggersCount, 26);
    assert.equal(readiness.migrationStatus.migration0016TablesPresent, 5);
    assert.ok(readiness.blockerCount >= 3);
    assert.ok(readiness.blockingReasons.some((r) => r.startsWith('owner_approved:')));
    assert.ok(readiness.blockingReasons.some((r) => r.startsWith('tds_compliance_approved:')));
  });

  // 12. List endpoints & formula-safe daily / individual member CSV statements
  await test('Masked list queries & daily/member CSV statements neutralize spreadsheet formulas and never leak plaintext', async () => {
    const db = createInMemoryPayoutPool();
    const adapter = new CashfreePayoutV2Adapter({
      env: 'sandbox', clientId: 'c', clientSecret: 's', apiVersion: '2024-01-01',
      fetchImpl: (async () => new Response('{}', { status: 200 })) as typeof fetch,
    });
    const svc = new RealPayoutService(db.pool, { providerAdapter: adapter, encryptionKeyOverride: encKey });
    db.bankAccounts.set('ELV-C-CSV', {
      id: 'mba-csv', account_id: 'ELV-C-CSV', bank_version: 2, account_holder_name: 'CSV Member',
      bank_name: 'Axis Bank', ifsc_code: 'UTIB0001234', account_number_encrypted: 'ENC_SECRET',
      account_number_last4: '4321', pan_last4: '999Z', kyc_status: 'verified', verification_status: 'verified',
      updated_at: new Date(),
    });
    db.instructions.set('pi-csv', {
      id: 'pi-csv', instruction_ref: 'PI-CSV-01', environment: 'sandbox', withdrawal_request_id: 'w-csv',
      account_id: 'ELV-C-CSV', bank_version: 2, gross_amount_paise: '100000', tds_amount_paise: '10000',
      deductions_amount_paise: '0', net_payout_paise: '90000', payment_method: 'imps',
      provider_name: 'cashfree_payouts_v2', provider_txn_id: 'CF_CSV_1', maker_id: 'MK', checker_id: 'CK',
      compliance_status: 'clear', status: 'succeeded', failure_reason: '=SUM(1+1)',
      created_at: new Date('2026-12-28T10:00:00Z'), updated_at: new Date('2026-12-28T10:05:00Z'),
    });

    const banks = await svc.listMemberBankAccountsMasked();
    assert.equal(banks.length, 1);
    assert.equal(banks[0].accountNumberMasked, 'XXXXXX4321');
    assert.equal((banks[0] as any).account_number_encrypted, undefined);

    const list = await svc.listPayoutInstructions('sandbox');
    assert.equal(list.length, 1);
    assert.equal(list[0].bankMasked, 'XXXXXX4321');

    const dailyCsv = await svc.buildDailyPayoutReportCsv({ environment: 'sandbox', dateIso: '2026-12-28' });
    assert.equal(dailyCsv.rowCount, 1);
    assert.ok(dailyCsv.csv.includes('"\'=SUM(1+1)"')); // Formula neutralized!
    assert.ok(dailyCsv.csv.includes('"900.00"'));
    assert.ok(dailyCsv.csv.includes('"XXXXXX4321"'));
    assert.ok(!dailyCsv.csv.includes('ENC_SECRET'));

    const memberCsv = await svc.buildMemberPayoutStatementCsv({ environment: 'sandbox', accountId: 'ELV-C-CSV' });
    assert.equal(memberCsv.rowCount, 1);
    assert.ok(memberCsv.csv.includes('"AUTHORITATIVE_SUMMARY"'));
    assert.ok(memberCsv.csv.includes('"\'=SUM(1+1)"'));
  });

  console.log(`\nALL ${passed}/${passed} CASHFREE PAYOUTS V2 OFFLINE TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error('Cashfree Payouts V2 test suite failed:', err);
  process.exit(1);
});
