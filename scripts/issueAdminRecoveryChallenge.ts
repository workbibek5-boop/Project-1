/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Owner-Controlled One-Time Admin Recovery Challenge Issuer (CLI-ONLY)
 *
 * Issues a short-lived, single-use authorization challenge for the in-app
 * Manual Admin Credential Reset screen WITHOUT resetting credentials directly
 * or requiring the owner to remember the old password.
 *
 * Security rules:
 *  - Never exposed as an unauthenticated HTTP route.
 *  - Stores ONLY a domain-separated salted scrypt hash in PostgreSQL.
 *  - Invalidates any previous unused challenge on the target Super Admin.
 *  - Never writes the plaintext code or hash to audit_logs.
 *  - Prints the one-time code ONCE to stdout for the owner's trusted terminal.
 *
 * Usage:
 *   npm run db:issue-admin-recovery
 *   [ADMIN_RECOVERY_USER_NUMBER='ELEVA-OWNER'] \
 *   [ADMIN_RECOVERY_TTL_MINUTES='15'] \
 *   [ADMIN_RECOVERY_ACTOR_ID='cli_owner_terminal'] \
 *   npm run db:issue-admin-recovery
 */

import { checkPostgresHealth, closePostgresPool, getPgPool } from '../src/db/postgres.ts';
import { generateAdminRecoveryCode, hashAdminRecoveryCode } from '../src/server/crypto.ts';
import { PostgresPackageLimitStore } from '../src/server/pgStore.ts';

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^MY_[A-Z0-9_]+$/i.test(trimmed)) return '';
  return trimmed;
}

async function main(): Promise<void> {
  const targetUserNumber = (cleanEnvValue(process.env.ADMIN_RECOVERY_USER_NUMBER) || 'ELEVA-OWNER').toUpperCase();
  const actorId = cleanEnvValue(process.env.ADMIN_RECOVERY_ACTOR_ID) || 'cli_owner_terminal';
  const rawTtl = Number(cleanEnvValue(process.env.ADMIN_RECOVERY_TTL_MINUTES) || '15');
  const ttlMinutes = Number.isFinite(rawTtl) ? Math.max(5, Math.min(30, Math.floor(rawTtl))) : 15;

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
    const store = new PostgresPackageLimitStore(pool);
    const plainCode = generateAdminRecoveryCode();
    const challengeHash = await hashAdminRecoveryCode(plainCode);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();

    const result = await store.issueAdminRecoveryChallenge({
      targetUserNumber,
      challengeHash,
      expiresAt,
      actorId,
    });

    if (!result.ok || !result.data) {
      console.error(`ERROR: Recovery challenge rejected (${result.code || 'FAILED'}): ${result.error}`);
      process.exit(1);
    }

    console.log('');
    console.log('=== ELEVA SUPER ADMIN ONE-TIME RECOVERY CHALLENGE ===');
    console.log(`Target Admin User ID : ${result.data.userNumber}`);
    console.log(`Immutable Account ID : ${result.data.accountId}`);
    console.log(`One-Time Code        : ${plainCode}`);
    console.log(`Expires At (UTC)     : ${result.data.expiresAt}`);
    console.log(`Validity             : ${ttlMinutes} minutes (single-use only)`);
    console.log('Note: Paste this code into Admin Login -> Owner Recovery Reset (or Settings -> Security).');
    console.log('      Do NOT share this code. It is NOT logged in the database.');
    console.log('=====================================================');
  } finally {
    await closePostgresPool();
  }
}

main().catch((err) => {
  console.error(
    'ERROR: Failed to issue Admin recovery challenge:',
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
});
