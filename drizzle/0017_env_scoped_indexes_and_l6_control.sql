-- ============================================================================
-- Migration 0017: Environment-Scoped Unique Indexes & Income Feature Controls
-- STATUS: PREPARED ONLY — DO NOT APPLY TO PRODUCTION WITHOUT OWNER APPROVAL!
-- ============================================================================
-- Purpose:
--   1. Scope `monthly_gpg_evaluations` unique index by `environment` so sandbox
--      and production rows for the same `(account_id, month_key)` never collide.
--   2. Scope `premium_qualifications` unique index by `environment` so sandbox
--      and production rows for the same `account_id` never collide.
--   3. Create `income_feature_controls` table for auditable, env-scoped Super
--      Admin toggles (such as Level 6 = 6%, default FALSE).
--      NOTE: Until this migration is approved and applied, the application
--      persists the L6 toggle safely in `audit_logs` (action='L6_INCOME_CONTROL_CHANGED')
--      with zero DDL changes and strict cross-env conflict guards on upserts.
-- ============================================================================

BEGIN;

-- 1. Environment-scoped unique index on monthly_gpg_evaluations
DROP INDEX IF EXISTS uq_mge_account_month;
CREATE UNIQUE INDEX IF NOT EXISTS uq_mge_env_account_month
  ON monthly_gpg_evaluations (environment, account_id, month_key);

-- 2. Environment-scoped unique index on premium_qualifications
DROP INDEX IF EXISTS uq_pq_account;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pq_env_account
  ON premium_qualifications (environment, account_id);

-- 3. Auditable income feature control table (no FK to matrix_trees!)
CREATE TABLE IF NOT EXISTS income_feature_controls (
  id text PRIMARY KEY,
  environment varchar(16) NOT NULL DEFAULT 'production',
  control_key varchar(64) NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  rate_bps integer NOT NULL DEFAULT 0,
  reason text NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ifc_env_key
  ON income_feature_controls (environment, control_key);

-- Default L6 strictly DISABLED in both environments (idempotent seed)
INSERT INTO income_feature_controls (id, environment, control_key, enabled, rate_bps, reason, updated_by)
VALUES
  ('ifc-prod-l6', 'production', 'l6_level_income', false, 600, 'Default policy: L6 disabled until Super Admin enables', 'system'),
  ('ifc-sbx-l6', 'sandbox', 'l6_level_income', false, 600, 'Default policy: L6 disabled until Super Admin enables', 'system')
ON CONFLICT (environment, control_key) DO NOTHING;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (run manually only if reverting migration 0017)
-- ============================================================================
-- BEGIN;
-- DROP TABLE IF EXISTS income_feature_controls;
-- DROP INDEX IF EXISTS uq_pq_env_account;
-- CREATE UNIQUE INDEX uq_pq_account ON premium_qualifications (account_id);
-- DROP INDEX IF EXISTS uq_mge_env_account_month;
-- CREATE UNIQUE INDEX uq_mge_account_month ON monthly_gpg_evaluations (account_id, month_key);
-- COMMIT;
