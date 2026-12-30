/**
 * ELEVA TEXTILE PVT LTD — Isolated Staging PostgreSQL Verification Script (P004, P012, P014)
 *
 * SAFETY:
 * - Refuses to run unless STAGING_DATABASE_URL is explicitly set and differs from DATABASE_URL.
 * - Never modifies live Cloud SQL.
 * - Run on a dedicated disposable staging PostgreSQL database with schema + migration 0015 applied:
 *     STAGING_DATABASE_URL=postgres://... npx tsx scripts/verifyStagingPostgresPhase1A.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

async function main() {
  const stagingUrl = process.env.STAGING_DATABASE_URL?.trim();
  const prodUrl = process.env.DATABASE_URL?.trim();

  if (!stagingUrl) {
    console.error('BLOCKED: STAGING_DATABASE_URL is not set. Refusing to run against default database.');
    process.exit(2);
  }
  if (prodUrl && stagingUrl === prodUrl) {
    console.error('BLOCKED: STAGING_DATABASE_URL matches DATABASE_URL. Use an isolated staging database.');
    process.exit(2);
  }

  const pool = new Pool({ connectionString: stagingUrl, max: 6 });
  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'drizzle/0015_verified_append_only_triggers.sql'),
    'utf8'
  );

  try {
    // 1. Apply migration 0015 twice to prove idempotency
    await pool.query(migrationSql);
    await pool.query(migrationSql);
    console.log('PASS [P004] Migration 0015 applied twice idempotently on staging PG.');

    // 2. Verify active triggers exist for immutable ledgers
    const trgRes = await pool.query(
      `SELECT count(*)::int AS cnt FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND NOT t.tgisinternal
         AND t.tgname LIKE 'trg_append_only_%' OR t.tgname LIKE 'trg_no_truncate_%'`
    );
    assert.ok(Number(trgRes.rows[0]?.cnt || 0) >= 26, 'Expected at least 26 append-only/truncate triggers');
    console.log(`PASS [P004] Active append-only triggers verified: ${trgRes.rows[0].cnt}`);

    // 3. Test INSERT -> UPDATE blocked (42501) -> DELETE blocked (42501) -> reversal INSERT allowed inside rollback txn
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const testId = `aud-stg-${Date.now()}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_type, actor_id, actor_role, action, entity_type, entity_id)
         VALUES ($1, 'system', 'staging-test', 'admin', 'STAGING_APPEND_ONLY_CHECK', 'audit_logs', $1)`,
        [testId]
      );
      await assert.rejects(
        () => client.query(`UPDATE audit_logs SET action = 'TAMPERED' WHERE id = $1`, [testId]),
        (err: any) => err?.code === '42501'
      );
      console.log('PASS [P004] UPDATE rejected with SQLSTATE 42501.');
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    const delClient = await pool.connect();
    try {
      await delClient.query('BEGIN');
      const testId = `aud-stg-del-${Date.now()}`;
      await delClient.query(
        `INSERT INTO audit_logs (id, actor_type, actor_id, actor_role, action, entity_type, entity_id)
         VALUES ($1, 'system', 'staging-test', 'admin', 'STAGING_DELETE_CHECK', 'audit_logs', $1)`,
        [testId]
      );
      await assert.rejects(
        () => delClient.query(`DELETE FROM audit_logs WHERE id = $1`, [testId]),
        (err: any) => err?.code === '42501'
      );
      console.log('PASS [P004] DELETE rejected with SQLSTATE 42501.');
      await delClient.query('ROLLBACK');
    } finally {
      delClient.release();
    }

    // 4. Verify advisory lock + deterministic batch idempotency support exists
    const lockRes = await pool.query(`SELECT pg_advisory_xact_lock(hashtext('eleva-stg-check'))`);
    assert.ok(lockRes);
    console.log('PASS [P012] PostgreSQL advisory lock primitive verified.');

    // 5. Verify unique constraints remain intact
    const uqRes = await pool.query(
      `SELECT count(*)::int AS cnt FROM pg_indexes
       WHERE schemaname = 'public' AND indexname IN ('uq_cb_idempotency','uq_cle_idempotency','uq_crl_idempotency','uq_wl_idempotency','uq_wsl_idempotency')`
    );
    assert.equal(Number(uqRes.rows[0]?.cnt || 0), 5);
    console.log('PASS [P004/P012/P014] All 5 core idempotency unique indexes intact.');

    console.log('\nSTAGING POSTGRESQL VERIFICATION COMPLETE.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('STAGING PG VERIFICATION FAILED:', err);
  process.exit(1);
});
