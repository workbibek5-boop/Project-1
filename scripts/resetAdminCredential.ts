/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Dedicated Server-Side Admin Credential Rotation & Recovery Script (CLI-ONLY)
 *
 * Never exposed as an unauthenticated HTTP route.
 * Never hardcodes, prints, or logs plaintext passwords or password hashes.
 *
 * Usage:
 *   ADMIN_RESET_NEW_PASSWORD='<strong-password>' \
 *   [ADMIN_RESET_USER_NUMBER='ELEVA-OWNER'] \
 *   [ADMIN_RESET_REASON='Authorized owner rotation'] \
 *   [ADMIN_RESET_ARCHIVE_SUPERSEDED='true'] \
 *   [ADMIN_RESET_ACTOR_ID='cli_owner_recovery'] \
 *   npm run db:reset-admin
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
  const targetUserNumber = (cleanEnvValue(process.env.ADMIN_RESET_USER_NUMBER) || 'ELEVA-OWNER').toUpperCase();
  const newPassword = cleanEnvValue(process.env.ADMIN_RESET_NEW_PASSWORD);
  const reason =
    cleanEnvValue(process.env.ADMIN_RESET_REASON) || 'Authorized Admin credential recovery/rotation';
  const actorId = cleanEnvValue(process.env.ADMIN_RESET_ACTOR_ID) || 'cli_owner_recovery';
  const archiveSupersededAdmins =
    cleanEnvValue(process.env.ADMIN_RESET_ARCHIVE_SUPERSEDED).toLowerCase() === 'true';
  const fullName = cleanEnvValue(process.env.ADMIN_RESET_FULL_NAME) || undefined;
  const email = cleanEnvValue(process.env.ADMIN_RESET_EMAIL) || undefined;
  const phone = cleanEnvValue(process.env.ADMIN_RESET_PHONE) || undefined;

  if (!newPassword || newPassword.length < 10) {
    console.error(
      'ERROR: ADMIN_RESET_NEW_PASSWORD must be set and at least 10 characters long. Refusing to proceed.'
    );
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
    const store = new PostgresPackageLimitStore(pool);
    const passwordHash = await hashPasswordScrypt(newPassword);

    const result = await store.rotateAdminCredential({
      targetUserNumber,
      passwordHash,
      actorId,
      reason,
      archiveSupersededAdmins,
      fullName,
      phone,
      email,
    });

    if (!result.ok || !result.data) {
      console.error(`ERROR: Admin credential rotation rejected (${result.code || 'FAILED'}): ${result.error}`);
      process.exit(1);
    }

    const { account, action, revokedSessionCount, archivedAdminIds } = result.data;
    console.log(
      JSON.stringify({
        ok: true,
        action,
        userNumber: account.userNumber,
        role: account.role,
        adminRoleCode: account.adminRoleCode,
        status: account.status,
        approvalStatus: account.approvalStatus,
        revokedSessionCount,
        archivedSupersededAdminCount: archivedAdminIds.length,
      })
    );
  } finally {
    await closePostgresPool();
  }
}

main().catch((err) => {
  console.error(
    'ERROR: Admin credential rotation failed unexpectedly:',
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
});
