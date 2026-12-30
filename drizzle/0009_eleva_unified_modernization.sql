-- ELEVA TEXTILE PVT LTD — Unified Modernization:
--   - Authoritative GPG Renewal Config (Personal ₹2,001, Team ₹4,001, default rate 41%)
--   - GPG Renewals & Max 1 Shirt + 1 Pant Monthly Product Entitlements
--   - Package Product Bundles & Customer Product Issue History
--   - Member Rank States (Franchise/Baron/Count/Pre-Marquess/Marquess/Pre-Duke/Duke + Senior S)
--   - Monthly Token Generation (15th) & Month-End Closing Runs (idempotent)
--   - Append-Only Company Reserve Ledger (redirects non-GPG payable income; preserves team BV)
--
-- Migration: 0009_eleva_unified_modernization
-- Strictly additive & reversible — preserves all records from migrations 0000..0008 untouched.

CREATE TABLE IF NOT EXISTS "gpg_renewal_config" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "personal_cost_paise" bigint NOT NULL DEFAULT 200100,
  "team_cost_paise" bigint NOT NULL DEFAULT 400100,
  "gpg_rate_bps" integer NOT NULL DEFAULT 4100,
  "shirt_sku" varchar(64),
  "pant_sku" varchar(64),
  "effective_date" varchar(10) NOT NULL,
  "updated_by" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_grc_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_grc_costs_pos" CHECK ("personal_cost_paise" > 0 AND "team_cost_paise" > 0),
  CONSTRAINT "chk_grc_rate_range" CHECK ("gpg_rate_bps" >= 0 AND "gpg_rate_bps" <= 10000)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_grc_env_effective" ON "gpg_renewal_config" ("environment", "effective_date");

CREATE TABLE IF NOT EXISTS "gpg_renewals" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "month_key" varchar(7) NOT NULL,
  "renewal_type" varchar(16) NOT NULL,
  "amount_paise" bigint NOT NULL,
  "payment_verified" boolean NOT NULL DEFAULT false,
  "payment_reference" text,
  "idempotency_key" varchar(192) NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_gr_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_gr_type" CHECK ("renewal_type" IN ('personal', 'team')),
  CONSTRAINT "chk_gr_amt_non_neg" CHECK ("amount_paise" >= 0),
  CONSTRAINT "chk_gr_month_fmt" CHECK ("month_key" ~ '^\d{4}-\d{2}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_gr_env_idem" ON "gpg_renewals" ("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_gr_env_acc_month_type" ON "gpg_renewals" ("environment", "account_id", "month_key", "renewal_type");

-- Strictly enforces MAX 1 Shirt + 1 Pant per member per monthly GPG period
CREATE TABLE IF NOT EXISTS "gpg_product_entitlements" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "month_key" varchar(7) NOT NULL,
  "shirt_qty" integer NOT NULL DEFAULT 1,
  "pant_qty" integer NOT NULL DEFAULT 1,
  "shirt_sku" varchar(64),
  "pant_sku" varchar(64),
  "qualified_by" varchar(24) NOT NULL,
  "issue_status" varchar(24) NOT NULL DEFAULT 'pending',
  "stock_deducted" boolean NOT NULL DEFAULT false,
  "issued_by" text,
  "issued_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_gpe_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_gpe_shirt_max1" CHECK ("shirt_qty" >= 0 AND "shirt_qty" <= 1),
  CONSTRAINT "chk_gpe_pant_max1" CHECK ("pant_qty" >= 0 AND "pant_qty" <= 1),
  CONSTRAINT "chk_gpe_qualified_by" CHECK ("qualified_by" IN ('personal', 'team', 'both')),
  CONSTRAINT "chk_gpe_issue_status" CHECK ("issue_status" IN ('pending', 'issued', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_gpe_env_acc_month" ON "gpg_product_entitlements" ("environment", "account_id", "month_key");

CREATE TABLE IF NOT EXISTS "package_product_bundles" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "package_code" varchar(4) NOT NULL,
  "product_id" text,
  "sku" varchar(64) NOT NULL,
  "product_name" text NOT NULL,
  "size" varchar(32) NOT NULL DEFAULT 'Standard',
  "color" varchar(48) NOT NULL DEFAULT 'Standard',
  "quantity_pcs" integer NOT NULL,
  "unit_allocation_paise" bigint NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "updated_by" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_ppb_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_ppb_pkg" CHECK ("package_code" IN ('C', 'B', 'F')),
  CONSTRAINT "chk_ppb_qty_pos" CHECK ("quantity_pcs" > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_ppb_env_pkg_sku_var" ON "package_product_bundles" ("environment", "package_code", "sku", "size", "color");

CREATE TABLE IF NOT EXISTS "customer_product_entitlements" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "source_allocation_id" text,
  "package_code" varchar(4) NOT NULL,
  "sku" varchar(64) NOT NULL,
  "product_name" text NOT NULL,
  "size" varchar(32) NOT NULL,
  "color" varchar(48) NOT NULL,
  "quantity_pcs" integer NOT NULL,
  "delivery_status" varchar(24) NOT NULL DEFAULT 'pending',
  "idempotency_key" varchar(192) NOT NULL,
  "issued_by" text,
  "issued_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_cpe_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_cpe_pkg" CHECK ("package_code" IN ('C', 'B', 'F')),
  CONSTRAINT "chk_cpe_qty_pos" CHECK ("quantity_pcs" > 0),
  CONSTRAINT "chk_cpe_status" CHECK ("delivery_status" IN ('pending', 'issued', 'delivered', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_cpe_idempotency" ON "customer_product_entitlements" ("idempotency_key");

CREATE TABLE IF NOT EXISTS "member_rank_states" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "current_category" varchar(4) NOT NULL,
  "rank_code" varchar(24) NOT NULL DEFAULT 'FRANCHISE',
  "is_senior_s" boolean NOT NULL DEFAULT false,
  "is_present" boolean NOT NULL DEFAULT true,
  "carried_forward_bv_paise" bigint NOT NULL DEFAULT 0,
  "rolling_3m_team_bv_paise" bigint NOT NULL DEFAULT 0,
  "qualifying_direct_c41_count" integer NOT NULL DEFAULT 0,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_mrs_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_mrs_cat" CHECK ("current_category" IN ('C', 'B', 'F')),
  CONSTRAINT "chk_mrs_rank" CHECK ("rank_code" IN ('FRANCHISE', 'BARON', 'COUNT', 'PRE_MARQUESS', 'MARQUESS', 'PRE_DUKE', 'DUKE'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mrs_env_account" ON "member_rank_states" ("environment", "account_id");

CREATE TABLE IF NOT EXISTS "monthly_income_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "month_key" varchar(7) NOT NULL,
  "run_type" varchar(24) NOT NULL,
  "idempotency_key" varchar(192) NOT NULL,
  "status" varchar(24) NOT NULL DEFAULT 'completed',
  "processed_members" integer NOT NULL DEFAULT 0,
  "total_payable_paise" bigint NOT NULL DEFAULT 0,
  "total_senior_override_paise" bigint NOT NULL DEFAULT 0,
  "total_company_reserve_paise" bigint NOT NULL DEFAULT 0,
  "summary_jsonb" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "executed_by" text NOT NULL,
  "executed_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_mir_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_mir_type" CHECK ("run_type" IN ('token_generation', 'month_end_close')),
  CONSTRAINT "chk_mir_month_fmt" CHECK ("month_key" ~ '^\d{4}-\d{2}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mir_idempotency" ON "monthly_income_runs" ("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mir_env_month_type" ON "monthly_income_runs" ("environment", "month_key", "run_type");

CREATE TABLE IF NOT EXISTS "company_reserve_ledger" (
  "id" text PRIMARY KEY NOT NULL,
  "environment" varchar(16) NOT NULL DEFAULT 'production',
  "month_key" varchar(7) NOT NULL,
  "source_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "source_type" varchar(32) NOT NULL,
  "amount_paise" bigint NOT NULL,
  "reason" text NOT NULL,
  "idempotency_key" varchar(192) NOT NULL,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_crl_env" CHECK ("environment" IN ('production', 'sandbox')),
  CONSTRAINT "chk_crl_amt_non_neg" CHECK ("amount_paise" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_crl_idempotency" ON "company_reserve_ledger" ("idempotency_key");

-- Append-only guard for company_reserve_ledger
CREATE OR REPLACE FUNCTION eleva_prevent_company_reserve_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'company_reserve_ledger is append-only; % is blocked', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_company_reserve_append_only ON "company_reserve_ledger";
CREATE TRIGGER trg_company_reserve_append_only
BEFORE UPDATE OR DELETE ON "company_reserve_ledger"
FOR EACH ROW EXECUTE FUNCTION eleva_prevent_company_reserve_mutation();

-- Ensure new Matrix trees default to 4-wide x 5-deep going forward (without altering existing trees)
ALTER TABLE "matrix_trees" ALTER COLUMN "positions_per_parent" SET DEFAULT 4;
ALTER TABLE "matrix_trees" ALTER COLUMN "max_depth" SET DEFAULT 5;
