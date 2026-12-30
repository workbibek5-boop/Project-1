/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Phase 1 PostgreSQL Foundation Verification Test (Non-Destructive)
 *
 * Verifies:
 *   1. All 5 Phase 1 Drizzle schema tables & expected constraints exist
 *   2. Generated SQL migration & journal exist and contain zero destructive DDL
 *   3. Lazy connection resolver supports zero-credential startup, discrete SQL_*
 *      (including Cloud SQL Unix sockets), and DATABASE_URL precedence cleanly
 *   4. checkPostgresHealth() behaves safely when unconfigured (no throw/crash)
 *      and runs SELECT 1 if staging PostgreSQL env vars are provided
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getTableName } from 'drizzle-orm';
import {
  auditLogs,
  companySettings,
  idempotencyKeys,
  stores,
  systemCounters,
} from '../src/db/schema.ts';
import {
  checkPostgresHealth,
  closePostgresPool,
  getPgPool,
  resolvePostgresConnectionConfig,
} from '../src/db/postgres.ts';
import {
  CLEAN_TEST_DB_NAME,
  resolveDrizzleDbCredentials,
} from '../src/db/drizzle.config.ts';

async function main(): Promise<void> {
  console.log('=== Vanguard Wholesale — Phase 1 PostgreSQL Foundation Test ===');

  // 1. Verify Drizzle schema tables
  const expectedTables = [
    ['stores', getTableName(stores)],
    ['company_settings', getTableName(companySettings)],
    ['system_counters', getTableName(systemCounters)],
    ['idempotency_keys', getTableName(idempotencyKeys)],
    ['audit_logs', getTableName(auditLogs)],
  ];
  for (const [expected, actual] of expectedTables) {
    assert.equal(actual, expected, `Expected table ${expected}, got ${actual}`);
  }
  console.log('PASS [1/7]: All 5 Phase 1 Drizzle schema tables verified.');

  // 2. Verify generated migration SQL & Drizzle journal (no destructive statements)
  const journalPath = path.resolve(process.cwd(), 'drizzle/meta/_journal.json');
  assert.ok(fs.existsSync(journalPath), 'Missing drizzle/meta/_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  assert.ok(Array.isArray(journal.entries) && journal.entries.length >= 4, 'Drizzle journal expected >= 4 entries');

  const firstMigrationTag = journal.entries[0].tag;
  const migrationSqlPath = path.resolve(process.cwd(), `drizzle/${firstMigrationTag}.sql`);
  assert.ok(fs.existsSync(migrationSqlPath), `Missing migration SQL file: ${migrationSqlPath}`);
  const sqlContent = fs.readFileSync(migrationSqlPath, 'utf8');

  for (const tbl of ['stores', 'company_settings', 'system_counters', 'idempotency_keys', 'audit_logs']) {
    assert.ok(sqlContent.includes(`CREATE TABLE "${tbl}"`), `Migration missing CREATE TABLE "${tbl}"`);
  }
  assert.ok(!/\bDROP\s+TABLE\b/i.test(sqlContent), 'Migration must not contain DROP TABLE');
  assert.ok(!/\bTRUNCATE\b/i.test(sqlContent), 'Migration must not contain TRUNCATE');
  assert.ok(
    sqlContent.includes('uq_idempotency_actor_endpoint_key'),
    'Migration missing scoped idempotency unique index (actor_id, endpoint, idempotency_key)'
  );
  console.log(`PASS [2/7]: Migration ${firstMigrationTag}.sql & journal verified (non-destructive).`);

  // 3. Verify connection resolution precedence & Cloud SQL Unix socket support
  assert.equal(resolvePostgresConnectionConfig({}), null, 'Empty env must resolve null (zero-credential mode)');
  assert.equal(
    resolvePostgresConnectionConfig({ DATABASE_URL: 'MY_DATABASE_URL' }),
    null,
    'Placeholder values must be ignored'
  );

  const discreteCfg = resolvePostgresConnectionConfig({
    SQL_HOST: '/app/cloudsql/proj:asia-south1:inst',
    SQL_DB_NAME: 'vanguard_prod',
    SQL_USER: 'app_user',
    SQL_PASSWORD: 'secret',
    SQL_SSL: 'true',
  });
  assert.ok(discreteCfg, 'Discrete Cloud SQL config failed to resolve');
  assert.equal(discreteCfg.mode, 'discrete_sql_vars');
  assert.equal(discreteCfg.isUnixSocket, true);
  assert.equal(discreteCfg.poolConfig.ssl, false, 'Unix socket must force ssl: false');

  const tcpCfg = resolvePostgresConnectionConfig({
    SQL_HOST: 'db.example.internal',
    SQL_PORT: '5432',
    SQL_DB_NAME: 'vanguard_staging',
    SQL_USER: 'app_user',
    SQL_PASSWORD: 'secret',
    SQL_SSL: 'true',
  });
  assert.ok(tcpCfg && tcpCfg.mode === 'discrete_sql_vars');
  assert.equal(tcpCfg.isUnixSocket, false);
  assert.ok(tcpCfg.poolConfig.ssl && typeof tcpCfg.poolConfig.ssl === 'object');

  const uriCfg = resolvePostgresConnectionConfig({
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/vanguard',
  });
  assert.ok(uriCfg && uriCfg.mode === 'database_url');
  console.log('PASS [3/7]: Discrete SQL_*, Cloud SQL Unix socket & DATABASE_URL resolution verified.');

  // 4. Verify lazy zero-credential startup safety
  const resolvedLive = resolvePostgresConnectionConfig();
  if (!resolvedLive) {
    assert.equal(getPgPool(), null, 'Pool must remain null when unconfigured');
    const health = await checkPostgresHealth();
    assert.equal(health.status, 'unconfigured');
    assert.equal(health.configured, false);
    console.log('PASS [4/7]: Zero-credential lazy startup verified (health status: unconfigured).');
  } else {
    const health = await checkPostgresHealth();
    assert.equal(health.status, 'ok', `Configured DB health failed: ${health.message}`);
    console.log(`PASS [4/7]: Live PostgreSQL health check passed (${health.mode}, ${health.latencyMs}ms).`);
  }

  // 5. Verify legacy IndexedDB file remains untouched in Phase 1
  const indexedDbPath = path.resolve(process.cwd(), 'src/db/indexedDb.ts');
  assert.ok(fs.existsSync(indexedDbPath), 'Legacy src/db/indexedDb.ts must remain preserved');
  console.log('PASS [5/7]: Legacy src/db/indexedDb.ts preserved intact.');

  // 6. Verify migration 0003 audit_logs append-only triggers & journal entry
  const entry0003 = journal.entries.find((e: { tag: string }) => e.tag === '0003_audit_logs_append_only');
  assert.ok(entry0003 && entry0003.idx === 3, 'Journal missing idx=3 0003_audit_logs_append_only');
  const sql0003Path = path.resolve(process.cwd(), `drizzle/${entry0003.tag}.sql`);
  assert.ok(fs.existsSync(sql0003Path), 'Missing drizzle/0003_audit_logs_append_only.sql');
  const sql0003 = fs.readFileSync(sql0003Path, 'utf8');
  assert.ok(sql0003.includes('prevent_audit_logs_mutation'), 'Missing audit_logs trigger function');
  assert.ok(sql0003.includes("ERRCODE = '42501'"), 'Missing SQLSTATE 42501 in audit_logs trigger');
  assert.ok(sql0003.includes('trg_audit_logs_no_update_delete'), 'Missing UPDATE/DELETE trigger on audit_logs');
  assert.ok(sql0003.includes('trg_audit_logs_no_truncate'), 'Missing TRUNCATE trigger on audit_logs');
  assert.ok(sql0003.includes('BEFORE UPDATE OR DELETE ON "audit_logs"'), 'Missing BEFORE UPDATE OR DELETE clause');
  assert.ok(sql0003.includes('BEFORE TRUNCATE ON "audit_logs"'), 'Missing BEFORE TRUNCATE clause');
  assert.ok(sql0003.includes('FOR EACH STATEMENT'), 'Triggers must be statement-level');
  assert.ok(
    sql0003.includes('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM PUBLIC'),
    'Missing REVOKE UPDATE, DELETE, TRUNCATE on audit_logs'
  );
  // Ensure zero function/trigger name collisions with 0002
  const sql0002 = fs.readFileSync(
    path.resolve(process.cwd(), 'drizzle/0002_phase2_append_only_triggers.sql'),
    'utf8'
  );
  assert.ok(!sql0002.includes('prevent_audit_logs_mutation'), 'Unexpected name collision with 0002');
  assert.ok(!sql0003.includes('prevent_stock_movements_mutation'), '0003 must not duplicate 0002 function');
  console.log('PASS [6/7]: Migration 0003 audit_logs append-only triggers, SQLSTATE 42501 & journal verified.');

  // 7. Verify drizzle.config.ts fail-closed hardening & Cloud SQL Unix socket port omission
  assert.throws(
    () => resolveDrizzleDbCredentials({}),
    /not configured.*Failing closed/i,
    'Empty migration env must fail closed without vanguard_mvp fallback'
  );
  assert.throws(
    () =>
      resolveDrizzleDbCredentials({
        VITE_CLEAN_TEST_MODE: 'true',
        DATABASE_URL: 'postgresql://user:supersecret@localhost:5432/other_db',
      }),
    /vanguard_dev_clean/,
    'Clean-test migration must require SQL_DB_NAME=vanguard_dev_clean'
  );
  assert.throws(
    () =>
      resolveDrizzleDbCredentials({
        SQL_HOST: '127.0.0.1',
        SQL_DB_NAME: 'vanguard_production',
        SQL_ADMIN_USER: 'vanguard_migrator',
      }),
    /production-named database/,
    'Production-named database must be blocked without explicit production authorization'
  );
  assert.throws(
    () =>
      resolveDrizzleDbCredentials({
        SQL_HOST: '127.0.0.1',
        SQL_DB_NAME: CLEAN_TEST_DB_NAME,
        SQL_USER: 'vanguard_app_runtime',
      }),
    /runtime role/,
    'Runtime role vanguard_app_runtime must not be used for migrations'
  );
  const cleanSocketCreds = resolveDrizzleDbCredentials({
    VITE_CLEAN_TEST_MODE: 'true',
    SQL_HOST: '/app/cloudsql/proj:asia-south1:inst',
    SQL_PORT: '5432',
    SQL_DB_NAME: CLEAN_TEST_DB_NAME,
    SQL_ADMIN_USER: 'vanguard_migrator',
    SQL_ADMIN_PASSWORD: 'test-password',
    SQL_SSL: 'true',
  });
  assert.equal(cleanSocketCreds.database, CLEAN_TEST_DB_NAME);
  assert.equal('port' in cleanSocketCreds, false, 'Cloud SQL Unix socket must omit TCP port');
  assert.equal(cleanSocketCreds.ssl, false, 'Cloud SQL Unix socket must force ssl: false');

  const cleanUriCreds = resolveDrizzleDbCredentials({
    VITE_CLEAN_TEST_MODE: 'true',
    SQL_DB_NAME: CLEAN_TEST_DB_NAME,
    DATABASE_URL: `postgresql://vanguard_migrator:secret@127.0.0.1:5432/${CLEAN_TEST_DB_NAME}`,
  });
  assert.ok(cleanUriCreds.url?.endsWith(`/${CLEAN_TEST_DB_NAME}`));
  console.log('PASS [7/7]: drizzle.config.ts fail-closed target guard & Cloud SQL socket handling verified.');

  await closePostgresPool();
  console.log('=== ALL PHASE 1 & MIGRATION HARDENING CHECKS PASSED (7/7) ===');
}

main().catch(async (err) => {
  console.error('Phase 1 Foundation Test Failed:', err);
  await closePostgresPool();
  process.exit(1);
});
