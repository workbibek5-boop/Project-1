/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Idempotent Admin Bootstrap Script (Phase 1 — PostgreSQL + Env Credentials)
 *
 * Usage:
 *   npm run db:bootstrap-admin
 *
 * Requirements:
 *   - PostgreSQL configured via SQL_HOST/SQL_DB_NAME/SQL_USER/SQL_PASSWORD (or DATABASE_URL)
 *   - Migrations 0000–0012 already applied
 *   - ADMIN_USER_NUMBER and ADMIN_PASSWORD (min 8 chars) set in environment
 *
 * Safety Guarantees:
 *   - Never prints passwords, password hashes, or database credentials
 *   - Never invents default credentials
 *   - Never overwrites or resets an existing active Admin password hash
 *   - Refuses to escalate or reactivate any non-admin, inactive, or archived account
 */

import { checkPostgresHealth, closePostgresPool, getPgPool } from '../src/db/postgres.ts';
import { hashPasswordScrypt } from '../src/server/crypto.ts';
import { PostgresPackageLimitStore } from '../src/server/pgStore.ts';

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^MY_[A-Z0-9_]+$/i.test(trimmed)) return '';
  return trimmed;
}

async function main(): Promise<void> {
  const adminUserNumber = cleanEnvValue(process.env.ADMIN_USER_NUMBER);
  const adminPassword = cleanEnvValue(process.env.ADMIN_PASSWORD);
  const adminFullName = cleanEnvValue(process.env.ADMIN_FULL_NAME) || 'Eleva Administrator';
  const adminPhone = cleanEnvValue(process.env.ADMIN_PHONE) || '0000000000';
  const adminEmail = cleanEnvValue(process.env.ADMIN_EMAIL) || undefined;

  if (!adminUserNumber) {
    console.error('ERROR: ADMIN_USER_NUMBER is not set. Refusing to invent a default Admin ID.');
    process.exit(1);
  }
  if (!adminPassword || adminPassword.length < 8) {
    console.error('ERROR: ADMIN_PASSWORD must be set and at least 8 characters long.');
    process.exit(1);
  }

  const health = await checkPostgresHealth();
  if (health.status !== 'ok') {
    console.error(`ERROR: PostgreSQL is not ready (status: ${health.status}). ${health.message}`);
    process.exit(1);
  }

  const pool = getPgPool();
  if (!pool) {
    console.error('ERROR: PostgreSQL pool unavailable.');
    process.exit(1);
  }

  try {
    const tableCheck = await pool.query(
      `SELECT to_regclass('public.accounts') AS accounts_table`
    );
    if (!tableCheck.rows[0]?.accounts_table) {
      console.error(
        'ERROR: Table "accounts" does not exist. Apply migrations (npm run db:migrate) first.'
      );
      process.exit(1);
    }

    const store = new PostgresPackageLimitStore(pool);
    const passwordHash = await hashPasswordScrypt(adminPassword);
    const result = await store.ensureBootstrapAdmin({
      userNumber: adminUserNumber,
      passwordHash,
      fullName: adminFullName,
      phone: adminPhone,
      email: adminEmail,
    });

    if (!result.ok || !result.data) {
      console.error(`ERROR: Admin bootstrap rejected (${result.code || 'FAILED'}): ${result.error}`);
      process.exit(1);
    }

    const { account, action } = result.data;
    console.log(
      JSON.stringify({
        ok: true,
        action,
        userNumber: account.userNumber,
        role: account.role,
        status: account.status,
      })
    );
  } finally {
    await closePostgresPool();
  }
}

main().catch((err) => {
  console.error('ERROR: Admin bootstrap failed unexpectedly:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
