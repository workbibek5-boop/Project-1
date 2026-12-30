/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Portable Lazy PostgreSQL Pool & Drizzle Client
 *
 * Compatibility:
 *   - Managed PostgreSQL (TCP + optional SSL via discrete SQL_* or DATABASE_URL)
 *   - Google Cloud SQL PostgreSQL (Unix socket SQL_HOST=/app/cloudsql/... with ssl: false)
 *   - Zero-credential startup compatibility: never connects or runs SELECT 1 on import/boot
 */

import { Pool } from 'pg';
import type { PoolConfig } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.ts';

export type PostgresDb = NodePgDatabase<typeof schema>;

export interface ResolvedPostgresConfig {
  mode: 'discrete_sql_vars' | 'database_url';
  isUnixSocket: boolean;
  poolConfig: PoolConfig;
}

export interface PostgresHealthResult {
  status: 'unconfigured' | 'ok' | 'error';
  configured: boolean;
  mode: 'discrete_sql_vars' | 'database_url' | null;
  latencyMs?: number;
  message: string;
}

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^MY_[A-Z0-9_]+$/i.test(trimmed)) return '';
  return trimmed;
}

function parseSslOption(rawSsl: string | undefined, isUnixSocket: boolean): PoolConfig['ssl'] {
  if (isUnixSocket) return false;
  const val = (rawSsl ?? '').trim().toLowerCase();
  if (val === 'true' || val === '1' || val === 'require') {
    return { rejectUnauthorized: false };
  }
  return false;
}

export function resolvePostgresConnectionConfig(
  env: Record<string, string | undefined> = process.env
): ResolvedPostgresConfig | null {
  const maxPool = Math.min(50, Math.max(1, Number(env.DB_POOL_MAX) || 10));
  const sqlHost = cleanEnvValue(env.SQL_HOST);
  const sqlDbName = cleanEnvValue(env.SQL_DB_NAME);
  const sqlUser = cleanEnvValue(env.SQL_USER);
  const sqlPassword = cleanEnvValue(env.SQL_PASSWORD);
  const sqlPort = Number(cleanEnvValue(env.SQL_PORT)) || 5432;

  // Option A: Discrete SQL_* parameters (preferred for Cloud SQL & portable deployments)
  if (sqlHost && sqlDbName && sqlUser) {
    const isUnixSocket = sqlHost.startsWith('/');
    return {
      mode: 'discrete_sql_vars',
      isUnixSocket,
      poolConfig: {
        host: sqlHost,
        ...(isUnixSocket ? {} : { port: sqlPort }),
        user: sqlUser,
        password: sqlPassword,
        database: sqlDbName,
        ssl: parseSslOption(env.SQL_SSL, isUnixSocket),
        max: maxPool,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      },
    };
  }

  // Option B: Standard PostgreSQL connection URI
  const databaseUrl = cleanEnvValue(env.DATABASE_URL);
  if (databaseUrl) {
    const isUnixSocket = databaseUrl.includes('/cloudsql/');
    return {
      mode: 'database_url',
      isUnixSocket,
      poolConfig: {
        connectionString: databaseUrl,
        ssl: parseSslOption(env.SQL_SSL, isUnixSocket),
        max: maxPool,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      },
    };
  }

  return null;
}

let cachedPool: Pool | null = null;
let cachedDb: PostgresDb | null = null;
let cachedMode: 'discrete_sql_vars' | 'database_url' | null = null;

export function getPgPool(): Pool | null {
  if (cachedPool) return cachedPool;
  const resolved = resolvePostgresConnectionConfig();
  if (!resolved) return null;

  cachedPool = new Pool(resolved.poolConfig);
  cachedMode = resolved.mode;
  return cachedPool;
}

export function getPostgresDb(): PostgresDb | null {
  if (cachedDb) return cachedDb;
  const pool = getPgPool();
  if (!pool) return null;

  cachedDb = drizzle(pool, { schema });
  return cachedDb;
}

export async function checkPostgresHealth(): Promise<PostgresHealthResult> {
  const resolved = resolvePostgresConnectionConfig();
  if (!resolved) {
    return {
      status: 'unconfigured',
      configured: false,
      mode: null,
      message: 'PostgreSQL credentials are not configured; running in zero-credential mode.',
    };
  }

  const pool = getPgPool();
  if (!pool) {
    return {
      status: 'unconfigured',
      configured: false,
      mode: null,
      message: 'PostgreSQL pool unavailable.',
    };
  }

  const startedAt = Date.now();
  try {
    await pool.query('SELECT 1 AS ok');
    return {
      status: 'ok',
      configured: true,
      mode: cachedMode ?? resolved.mode,
      latencyMs: Date.now() - startedAt,
      message: 'PostgreSQL connection healthy.',
    };
  } catch (err) {
    console.error('[postgres-health] Database connectivity check failed:', err);
    return {
      status: 'error',
      configured: true,
      mode: cachedMode ?? resolved.mode,
      latencyMs: Date.now() - startedAt,
      message: 'PostgreSQL connection check failed.',
    };
  }
}

export async function closePostgresPool(): Promise<void> {
  if (cachedPool) {
    await cachedPool.end();
    cachedPool = null;
    cachedDb = null;
    cachedMode = null;
  }
}
