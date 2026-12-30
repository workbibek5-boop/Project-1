/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Convenience Drizzle entrypoint delegating to the single lazy pool in ./postgres.ts
 */
export {
  checkPostgresHealth,
  closePostgresPool,
  getPgPool,
  getPostgresDb,
  resolvePostgresConnectionConfig,
  type PostgresDb,
  type PostgresHealthResult,
  type ResolvedPostgresConfig,
} from './postgres.ts';
