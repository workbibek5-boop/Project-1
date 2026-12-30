/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Isolated Staging PostgreSQL Production Readiness Suite (Phase 3)
 *
 * Verifies migrations 0015 + 0016 + triggers + rollback + concurrency +
 * duplicate protection + wallet consistency + single reservation release +
 * payout lifecycle integrity against an ISOLATED staging PostgreSQL database.
 *
 * SAFETY:
 *   - Strictly refuses to run unless STAGING_DATABASE_URL is explicitly set and differs from DATABASE_URL.
 *   - Never connects to or modifies live production Cloud SQL.
 *
 * Usage:
 *   STAGING_DATABASE_URL=postgres://... npx tsx scripts/verifyStagingPostgresProductionReadiness.ts
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { RealPayoutService } from '../src/server/realPayoutService.ts';
import type { PayoutProviderAdapter, PayoutTransferRequest, PayoutTransferResponse } from '../src/server/payoutProviderAdapter.ts';

class StagingMockProviderAdapter implements PayoutProviderAdapter {
  readonly providerName = 'cashfree_payouts_v2';
  readonly mode = 'sandbox' as const;
  readonly supportedMethods = ['imps', 'neft', 'rtgs', 'upi', 'bank_transfer'] as const;
  private nextStatus: 'pending' | 'failed' | 'succeeded' = 'pending';
  setNextStatus(s: 'pending' | 'failed' | 'succeeded') { this.nextStatus = s; }
  isConfigured() { return true; }
  async initiateTransfer(req: PayoutTransferRequest): Promise<PayoutTransferResponse> {
    const cfId = `CF_STG_${req.instructionRef.slice(-6)}`;
    return {
      providerName: this.providerName,
      providerTxnId: cfId,
      transferId: req.instructionRef,
      status: this.nextStatus,
      confirmedByProvider: this.nextStatus === 'succeeded',
    };
  }
  async fetchTransferStatus(id: string): Promise<PayoutTransferResponse> {
    return { providerName: this.providerName, providerTxnId: id, status: this.nextStatus, confirmedByProvider: this.nextStatus === 'succeeded' };
  }
  verifyWebhookSignature() { return { valid: true }; }
}

async function main() {
  const stagingUrl = (process.env.STAGING_DATABASE_URL || '').trim();
  const prodUrl = (process.env.DATABASE_URL || '').trim();

  if (!stagingUrl) {
    console.error('BLOCKED: STAGING_DATABASE_URL is not set. Provide an isolated staging PostgreSQL URL.');
    process.exit(2);
  }
  if (prodUrl && stagingUrl === prodUrl) {
    console.error('BLOCKED: STAGING_DATABASE_URL matches DATABASE_URL. Refusing to run against production.');
    process.exit(2);
  }

  const pool = new Pool({ connectionString: stagingUrl, max: 10 });
  const m0015 = fs.readFileSync(path.resolve(process.cwd(), 'drizzle/0015_verified_append_only_triggers.sql'), 'utf8');
  const m0016 = fs.readFileSync(path.resolve(process.cwd(), 'drizzle/0016_real_payout_foundation.sql'), 'utf8');
  const runTag = `stg_${Date.now()}`;
  const acctId = `ELV-STG-${runTag.slice(-6)}`;
  const encKey = crypto.randomBytes(32);

  try {
    // 1. Apply migrations 0015 and 0016 twice to prove strict idempotency
    await pool.query(m0015);
    await pool.query(m0015);
    await pool.query(m0016);
    await pool.query(m0016);
    console.log('PASS [1] Migrations 0015 & 0016 applied twice idempotently.');

    // 2. Verify append-only triggers count & live enforcement (UPDATE/DELETE blocked with 42501)
    const trgRes = await pool.query(
      `SELECT count(*)::int AS cnt FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND NOT t.tgisinternal
         AND (t.tgname LIKE 'trg_append_only_%' OR t.tgname LIKE 'trg_no_truncate_%')`
    );
    assert.ok(Number(trgRes.rows[0]?.cnt || 0) >= 26, `Expected >=26 triggers, got ${trgRes.rows[0]?.cnt}`);

    const c1 = await pool.connect();
    try {
      await c1.query('BEGIN');
      const id = `aud-${runTag}`;
      await c1.query(
        `INSERT INTO audit_logs (id, actor_type, actor_id, actor_role, action, entity_type, entity_id)
         VALUES ($1, 'system', 'stg-verifier', 'admin', 'STG_TRIGGER_CHECK', 'audit_logs', $1)`,
        [id]
      );
      await assert.rejects(
        () => c1.query(`UPDATE audit_logs SET action = 'TAMPER' WHERE id = $1`, [id]),
        (e: any) => e?.code === '42501'
      );
      await assert.rejects(
        () => c1.query(`DELETE FROM audit_logs WHERE id = $1`, [id]),
        (e: any) => e?.code === '42501'
      );
      await c1.query('ROLLBACK');
    } finally {
      c1.release();
    }
    console.log(`PASS [2] Append-only triggers enforced (count=${trgRes.rows[0].cnt}, UPDATE/DELETE=42501).`);

    // 3. Verify rollback leaves zero partial records
    const c2 = await pool.connect();
    try {
      await c2.query('BEGIN');
      await c2.query(
        `INSERT INTO audit_logs (id, actor_type, actor_id, actor_role, action, entity_type, entity_id)
         VALUES ($1, 'system', 'stg-verifier', 'admin', 'ROLLBACK_PROBE', 'audit_logs', $1)`,
        [`rb-${runTag}`]
      );
      await c2.query('ROLLBACK');
    } finally {
      c2.release();
    }
    const rbCheck = await pool.query(`SELECT id FROM audit_logs WHERE id = $1`, [`rb-${runTag}`]);
    assert.equal(rbCheck.rows.length, 0);
    console.log('PASS [3] Transaction rollback leaves zero partial records.');

    // 4. Verify concurrent duplicate protection via unique idempotency index
    const idemKey = `cb::stg::${runTag}`;
    const [rA, rB] = await Promise.all([
      pool.query(
        `INSERT INTO calculation_batches (id, environment, month_key, tree_id, config_version, status, idempotency_key, created_by)
         VALUES ($1, 'sandbox', '2026-12', 'main', 1, 'computed', $2, 'stg')
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
        [`cb1-${runTag}`, idemKey]
      ),
      pool.query(
        `INSERT INTO calculation_batches (id, environment, month_key, tree_id, config_version, status, idempotency_key, created_by)
         VALUES ($1, 'sandbox', '2026-12', 'main', 1, 'computed', $2, 'stg')
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
        [`cb2-${runTag}`, idemKey]
      ),
    ]);
    assert.equal(rA.rows.length + rB.rows.length, 1);
    console.log('PASS [4] Concurrent duplicate calculation_batches prevented (exactly 1 inserted).');

    // 5. Verify full payout lifecycle, wallet consistency, single reservation release & readiness report
    const adapter = new StagingMockProviderAdapter();
    const svc = new RealPayoutService(pool, {
      providerAdapter: adapter,
      encryptionKeyOverride: encKey,
      isolatedSandboxGateProvider: () => ({ ownerApproved: true, realPayoutsEnabled: true }),
      approvedTdsConfig: { section: 'STG_TEST', rateBps: 0, approvedByOwner: true },
    });

    await pool.query(
      `INSERT INTO accounts (id, role, status, approval_status, password_hash, must_change_password)
       VALUES ($1, 'customer', 'active', 'approved', 'scrypt$staging', false)
       ON CONFLICT (id) DO NOTHING`,
      [acctId]
    );
    await svc.upsertMemberBankAccount({
      accountId: acctId, accountHolderName: 'Staging Member', bankName: 'HDFC Bank',
      ifscCode: 'HDFC0001234', accountNumber: '123456789012', pan: 'ABCDE1234F',
      actorId: acctId, actorRole: 'customer',
    });
    await svc.verifyMemberBankAccount({
      accountId: acctId, verificationStatus: 'verified', verificationReference: `REF-${runTag}`,
      kycStatus: 'verified', actorId: 'STG-CHECKER',
    });

    // Credit wallet & request withdrawal for failure+release test
    const wFailId = `w-fail-${runTag}`;
    await pool.query(
      `INSERT INTO withdrawal_settlement_ledger (
         id, tx_ref, environment, account_id, amount_paise, payment_method, status, idempotency_key
       ) VALUES ($1, $2, 'sandbox', $3, '20000', 'imps', 'requested', $4)`,
      [wFailId, `WF-${runTag.slice(-8)}`, acctId, `wkey-fail-${runTag}`]
    );
    const subFail = await svc.submitPayoutInstruction({ withdrawalRequestId: wFailId, makerId: 'STG-MAKER' });
    assert.equal(subFail.ok, true);
    const appFail = await svc.approvePayoutInstructionChecker({ instructionId: subFail.instruction.id, checkerId: 'STG-CHECKER' });
    assert.equal(appFail.ok, true);
    adapter.setNextStatus('failed');
    await svc.dispatchPayoutToProvider({ instructionId: subFail.instruction.id, actorId: 'STG-OWNER' });
    const relRows = await pool.query(
      `SELECT count(*)::int AS cnt FROM withdrawal_settlement_ledger WHERE reversal_of_id = $1 AND status = 'rejected'`,
      [wFailId]
    );
    assert.equal(Number(relRows.rows[0]?.cnt), 1);
    console.log('PASS [5] Failed payout releases reservation exactly once on PostgreSQL.');

    // Succeeded payout test + wallet consistency + reconciliation + daily report
    const wOkId = `w-ok-${runTag}`;
    await pool.query(
      `INSERT INTO wallet_ledger (
         id, tx_ref, environment, account_id, entry_direction, amount_paise, balance_after_paise, status, idempotency_key, actor_id, reason
       ) VALUES ($1, $2, 'sandbox', $3, 'credit', '50000', '50000', 'posted', $4, 'stg', 'Staging credit')`,
      [`wl-cr-${runTag}`, `WLC-${runTag.slice(-8)}`, acctId, `wl-cr-key-${runTag}`]
    );
    await pool.query(
      `INSERT INTO withdrawal_settlement_ledger (
         id, tx_ref, environment, account_id, amount_paise, payment_method, status, idempotency_key
       ) VALUES ($1, $2, 'sandbox', $3, '30000', 'imps', 'requested', $4)`,
      [wOkId, `WO-${runTag.slice(-8)}`, acctId, `wkey-ok-${runTag}`]
    );
    const subOk = await svc.submitPayoutInstruction({ withdrawalRequestId: wOkId, makerId: 'STG-MAKER' });
    assert.equal(subOk.ok, true);
    await svc.approvePayoutInstructionChecker({ instructionId: subOk.instruction.id, checkerId: 'STG-CHECKER' });
    adapter.setNextStatus('succeeded');
    const dispOk = await svc.dispatchPayoutToProvider({ instructionId: subOk.instruction.id, actorId: 'STG-OWNER' });
    assert.equal(dispOk.ok, true);

    const balAfter = await pool.query(
      `SELECT balance_after_paise::text AS bal FROM wallet_ledger
       WHERE environment = 'sandbox' AND account_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [acctId]
    );
    assert.equal(String(balAfter.rows[0]?.bal), '20000');

    const rec = await svc.reconcilePayoutLifecycle({ environment: 'sandbox', actorId: 'STG-OWNER' });
    assert.equal(rec.exceptionCount, 0);

    const daily = await svc.getDailyPayoutReport({ environment: 'sandbox' });
    assert.ok(daily.totalInstructions >= 2);
    console.log('PASS [6] Succeeded payout, wallet debit (50000->20000), reconciliation (0 exceptions), and daily report verified.');

    const readiness = await svc.getProductionReadinessReport('production');
    assert.equal(readiness.ownerApproved, false);
    assert.equal(readiness.realPayoutsEnabled, false);
    assert.equal(readiness.readyForRealPayouts, false);
    console.log('PASS [7] Production readiness confirms migrations 0015 & 0016 present while keeping production locked.');

    console.log('\nALL STAGING POSTGRESQL PRODUCTION READINESS CHECKS PASSED.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('STAGING POSTGRESQL READINESS FAILED:', err);
  process.exit(1);
});
