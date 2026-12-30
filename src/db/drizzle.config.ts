import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

export const CLEAN_TEST_DB_NAME = 'vanguard_dev_clean';

export interface DrizzlePostgresCredentials {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
  ssl?: false | { rejectUnauthorized: false };
  url?: string;
}

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^MY_[A-Z0-9_]+$/i.test(trimmed)) return '';
  return trimmed;
}

function isTruthyFlag(raw: string | undefined): boolean {
  const normalized = cleanEnvValue(raw).toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function isCleanTestWorkflow(env: Record<string, string | undefined>): boolean {
  return (
    isTruthyFlag(env.VITE_CLEAN_TEST_MODE) ||
    isTruthyFlag(env.VANGUARD_CLEAN_TEST_MODE) ||
    cleanEnvValue(env.DRIZZLE_MIGRATION_ENV).toLowerCase() === 'clean_test'
  );
}

/**
 * Never auto-loads `.env` via `dotenv/config` (prevents accidental production credential leakage).
 * Only loads an explicit non-production env file if `DRIZZLE_ENV_FILE` is specified.
 */
function loadExplicitEnvFile(env: Record<string, string | undefined>): void {
  const explicitFile = cleanEnvValue(env.DRIZZLE_ENV_FILE);
  if (!explicitFile) return;

  const resolvedPath = path.resolve(process.cwd(), explicitFile);
  const baseName = path.basename(resolvedPath).toLowerCase();
  if (isCleanTestWorkflow(env) && (baseName === '.env' || /prod|production/i.test(baseName))) {
    throw new Error(
      `Refusing DRIZZLE_ENV_FILE="${baseName}" during clean-test workflow; use an isolated clean-test env file.`
    );
  }
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Requested DRIZZLE_ENV_FILE does not exist: ${explicitFile}`);
  }
  dotenv.config({ path: resolvedPath, override: false });
}

function isOfflineSchemaOnlyCliInvocation(argv: string[] = process.argv): boolean {
  const args = argv.slice(2).map((a) => a.trim().toLowerCase());
  return args.some((a) => a === 'check' || a === 'generate' || a === 'up');
}

function parseSslSetting(rawSsl: string | undefined, isUnixSocket: boolean): false | { rejectUnauthorized: false } {
  if (isUnixSocket) return false;
  const val = cleanEnvValue(rawSsl).toLowerCase();
  if (val === 'true' || val === '1' || val === 'require') {
    return { rejectUnauthorized: false };
  }
  return false;
}

function extractDatabaseNameFromUrl(databaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('Malformed DATABASE_URL for Drizzle migration (URI parse failed).');
  }
  const dbName = parsed.pathname.replace(/^\/+/, '').trim();
  if (!dbName) {
    throw new Error('DATABASE_URL must specify an explicit target database name in its path.');
  }
  return dbName;
}

function enforceTargetDatabasePolicy(dbName: string, env: Record<string, string | undefined>): void {
  const cleanWorkflow = isCleanTestWorkflow(env);
  if (cleanWorkflow) {
    if (cleanEnvValue(env.SQL_DB_NAME) !== CLEAN_TEST_DB_NAME || dbName !== CLEAN_TEST_DB_NAME) {
      throw new Error(
        `Clean-test migration blocked: SQL_DB_NAME and target database must strictly equal "${CLEAN_TEST_DB_NAME}" (got "${dbName || '<unset>'}").`
      );
    }
    return;
  }

  if (/prod|production/i.test(dbName)) {
    const prodAllowed =
      isTruthyFlag(env.ALLOW_PRODUCTION_MIGRATION) &&
      cleanEnvValue(env.NODE_ENV).toLowerCase() === 'production';
    if (!prodAllowed) {
      throw new Error(
        `Refusing migration against production-named database "${dbName}" without explicit production authorization.`
      );
    }
  }
}

export function resolveDrizzleDbCredentials(
  env: Record<string, string | undefined> = process.env
): DrizzlePostgresCredentials {
  const sqlHost = cleanEnvValue(env.SQL_HOST);
  const sqlDbName = cleanEnvValue(env.SQL_DB_NAME);
  const adminUser = cleanEnvValue(env.SQL_ADMIN_USER);
  const runtimeUser = cleanEnvValue(env.SQL_USER);
  const sqlUser = adminUser || runtimeUser;
  const sqlPassword = adminUser
    ? cleanEnvValue(env.SQL_ADMIN_PASSWORD)
    : cleanEnvValue(env.SQL_PASSWORD);
  const databaseUrl = cleanEnvValue(env.DATABASE_URL);

  // Enforce discrete SQL_* clean-test target when both clean-test & URI might be mixed
  if (isCleanTestWorkflow(env) && sqlDbName !== CLEAN_TEST_DB_NAME) {
    throw new Error(
      `Clean-test migration requires explicit SQL_DB_NAME="${CLEAN_TEST_DB_NAME}". Failing closed.`
    );
  }

  // Option A: Discrete SQL_* variables (preferred for Cloud SQL Unix sockets & managed Postgres)
  if (sqlHost || sqlUser || (sqlDbName && !databaseUrl)) {
    if (!sqlHost || !sqlDbName || !sqlUser) {
      throw new Error(
        'Incomplete PostgreSQL migration configuration: SQL_HOST, SQL_DB_NAME, and SQL_ADMIN_USER are required.'
      );
    }
    if (!adminUser && runtimeUser === 'vanguard_app_runtime') {
      throw new Error(
        'Refusing migration with least-privilege runtime role "vanguard_app_runtime"; configure SQL_ADMIN_USER.'
      );
    }
    enforceTargetDatabasePolicy(sqlDbName, env);

    const isUnixSocket = sqlHost.startsWith('/');
    if (isUnixSocket) {
      return {
        host: sqlHost,
        user: sqlUser,
        ...(sqlPassword ? { password: sqlPassword } : {}),
        database: sqlDbName,
        ssl: false,
      };
    }

    const rawPort = cleanEnvValue(env.SQL_PORT);
    const parsedPort = rawPort ? Number(rawPort) : 5432;
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error(`Invalid SQL_PORT value "${rawPort}" for PostgreSQL TCP migration.`);
    }

    return {
      host: sqlHost,
      port: parsedPort,
      user: sqlUser,
      ...(sqlPassword ? { password: sqlPassword } : {}),
      database: sqlDbName,
      ssl: parseSslSetting(env.SQL_SSL, false),
    };
  }

  // Option B: Standard PostgreSQL connection URI (never falls back to hardcoded defaults)
  if (databaseUrl) {
    const dbName = extractDatabaseNameFromUrl(databaseUrl);
    enforceTargetDatabasePolicy(dbName, env);
    return {
      url: databaseUrl,
    };
  }

  throw new Error(
    'PostgreSQL migration target is not configured. Set SQL_HOST, SQL_DB_NAME, and SQL_ADMIN_USER (or DATABASE_URL). Failing closed.'
  );
}

function isDrizzleLiveDbCliInvocation(argv: string[] = process.argv): boolean {
  const args = argv.slice(2).map((a) => a.trim().toLowerCase());
  const liveCmds = new Set(['migrate', 'push', 'pull', 'introspect', 'drop', 'export', 'studio']);
  return args.some((a) => liveCmds.has(a));
}

loadExplicitEnvFile(process.env);

const baseConfig = defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});

if (isDrizzleLiveDbCliInvocation()) {
  // Fail closed immediately during real migration/push/pull CLI execution
  resolveDrizzleDbCredentials(process.env);
}

if (!isOfflineSchemaOnlyCliInvocation()) {
  Object.defineProperty(baseConfig, 'dbCredentials', {
    enumerable: true,
    configurable: true,
    get(): DrizzlePostgresCredentials {
      return resolveDrizzleDbCredentials(process.env);
    },
  });
}

export default baseConfig;
