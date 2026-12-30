-- ELEVA TEXTILE PVT LTD — Final System Integration (Production/Sandbox Isolation, Batch Growth, Verified Purchases & Matrix Rate Config)
-- Migration: 0008_final_system_integration
-- Standards:
--   - Additive only: preserves all rows from migrations 0000..0007 untouched (existing rows default to 'production')
--   - All monetary values stored as BIGINT integer paise (1 INR = 100 paise)
--   - All commission rates stored as INTEGER basis points (1% = 100 bps)
--   - Strict Sandbox vs Production isolation via environment CHECK ('production', 'sandbox')
--   - Missing/unapproved matrix level rate config blocks financial posting (never invented)

ALTER TABLE "matrix_trees"
  ADD COLUMN IF NOT EXISTS "environment" varchar(16) NOT NULL DEFAULT 'production';
ALTER TABLE "matrix_trees"
  DROP CONSTRAINT IF EXISTS "chk_mt_env";
ALTER TABLE "matrix_trees"
  ADD CONSTRAINT "chk_mt_env" CHECK ("environment" IN ('production', 'sandbox'));

ALTER TABLE "matrix_placements"
  ADD COLUMN IF NOT EXISTS "environment" varchar(16) NOT NULL DEFAULT 'production';
ALTER TABLE "matrix_placements"
  DROP CONSTRAINT IF EXISTS "chk_mp_env";
ALTER TABLE "matrix_placements"
  ADD CONSTRAINT "chk_mp_env" CHECK ("environment" IN ('production', 'sandbox'));

ALTER TABLE "premium_qualifications"
  ADD COLUMN IF NOT EXISTS "environment" varchar(16) NOT NULL DEFAULT 'production';
ALTER TABLE "premium_qualifications"
  DROP CONSTRAINT IF EXISTS "chk_pq_env";
ALTER TABLE "premium_qualifications"
  ADD CONSTRAINT "chk_pq_env" CHECK ("environment" IN ('production', 'sandbox'));

ALTER TABLE "monthly_gpg_evaluations"
  ADD COLUMN IF NOT EXISTS "environment" varchar(16) NOT NULL DEFAULT 'production';
ALTER TABLE "monthly_gpg_evaluations"
  DROP CONSTRAINT IF EXISTS "chk_mge_env";
ALTER TABLE "monthly_gpg_evaluations"
  ADD CONSTRAINT "chk_mge_env" CHECK ("environment" IN ('production', 'sandbox'));

ALTER TABLE "commission_ledger_entries"
  ADD COLUMN IF NOT EXISTS "environment" varchar(16) NOT NULL DEFAULT 'production';
ALTER TABLE "commission_ledger_entries"
  DROP CONSTRAINT IF EXISTS "chk_cle_env";
ALTER TABLE "commission_ledger_entries"
  ADD CONSTRAINT "chk_cle_env" CHECK ("environment" IN ('production', 'sandbox'));

-- Verified paid package purchase allocations (source of truth for income posting & refunds)
CREATE TABLE IF NOT EXISTS "package_purchase_allocations" (
  "id" text PRIMARY KEY NOT NULL,
  "allocation_number" varchar(64) NOT NULL,
  "idempotency_key" varchar(192) NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "sponsor_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "matrix_parent_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "tree_id" text NOT NULL REFERENCES "matrix_trees"("id") ON DELETE RESTRICT,
  "package_code" varchar(4) NOT NULL,
  "base_price_paise" bigint NOT NULL,
  "gst_percent_bps" integer NOT NULL DEFAULT 0,
  "gst_amount_paise" bigint NOT NULL DEFAULT 0,
  "gross_invoice_paise" bigint NOT NULL,
  "product_allocation_paise" bigint NOT NULL,
  "rapid_money_paise" bigint NOT NULL DEFAULT 0,
  "direct_upline_paise" bigint NOT NULL DEFAULT 0,
  "matrix_pool_paise" bigint NOT NULL DEFAULT 0,
  "company_profit_paise" bigint NOT NULL DEFAULT 0,
  "unallocated_hold_paise" bigint NOT NULL DEFAULT 0,
  "eligible_bv_paise" bigint NOT NULL DEFAULT 0,
  "payment_verified" boolean NOT NULL DEFAULT false,
  "payment_reference" text,
  "status" varchar(24) NOT NULL DEFAULT 'paid',
  "month_key" varchar(7) NOT NULL,
  "blocked_components_jsonb" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "refunded_at" timestamp with time zone,
  "refunded_by" text,
  "refund_reason" text,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_ppa_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_ppa_pkg" CHECK ("package_code" IN ('B', 'C', 'F')),
  CONSTRAINT "chk_ppa_status" CHECK ("status" IN ('paid', 'refunded', 'cancelled')),
  CONSTRAINT "chk_ppa_balanced" CHECK (
    "product_allocation_paise" + "rapid_money_paise" + "direct_upline_paise" +
    "matrix_pool_paise" + "company_profit_paise" + "unallocated_hold_paise" = "base_price_paise"
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_ppa_idempotency" ON "package_purchase_allocations" ("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_ppa_env_number" ON "package_purchase_allocations" ("environment", "allocation_number");
CREATE INDEX IF NOT EXISTS "idx_ppa_env_account" ON "package_purchase_allocations" ("environment", "account_id", "month_key");
CREATE INDEX IF NOT EXISTS "idx_ppa_env_sponsor" ON "package_purchase_allocations" ("environment", "sponsor_account_id");

-- Explicitly approved Matrix level commission rates (empty by default -> blocks posting rather than inventing)
CREATE TABLE IF NOT EXISTS "matrix_level_rules_config" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "tree_id" text NOT NULL REFERENCES "matrix_trees"("id") ON DELETE RESTRICT,
  "package_code" varchar(4) NOT NULL,
  "level_rates_bps_jsonb" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "tds_rate_bps" integer NOT NULL DEFAULT 0,
  "approval_status" varchar(24) NOT NULL DEFAULT 'pending_confirmation',
  "approved_by" text,
  "approved_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_mlrc_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_mlrc_pkg" CHECK ("package_code" IN ('B', 'C', 'F')),
  CONSTRAINT "chk_mlrc_approval" CHECK ("approval_status" IN ('confirmed', 'pending_confirmation'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mlrc_env_tree_pkg" ON "matrix_level_rules_config" ("environment", "tree_id", "package_code");

-- Batch member onboarding jobs (100 members per batch, supporting 100 -> 500+ sequential growth)
CREATE TABLE IF NOT EXISTS "batch_import_jobs" (
  "id" text PRIMARY KEY NOT NULL,
  "batch_code" varchar(64) NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "tree_id" text REFERENCES "matrix_trees"("id") ON DELETE RESTRICT,
  "status" varchar(24) NOT NULL DEFAULT 'validated',
  "requested_count" integer NOT NULL DEFAULT 0,
  "validated_count" integer NOT NULL DEFAULT 0,
  "committed_count" integer NOT NULL DEFAULT 0,
  "failed_count" integer NOT NULL DEFAULT 0,
  "report_jsonb" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "committed_at" timestamp with time zone,
  CONSTRAINT "chk_bij_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_bij_status" CHECK ("status" IN ('validated', 'committed', 'partial_failed', 'failed')),
  CONSTRAINT "chk_bij_batch_max" CHECK ("requested_count" >= 0 AND "requested_count" <= 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_bij_env_batch_code" ON "batch_import_jobs" ("environment", "batch_code");

-- Historical snapshot manifest log (pre-migration / pre-batch auditability)
CREATE TABLE IF NOT EXISTS "historical_backups" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "reason" text NOT NULL,
  "summary_jsonb" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_hb_env" CHECK ("environment" IN ('production', 'sandbox'))
);
