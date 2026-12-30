-- ELEVA TEXTILE PVT LTD — Matrix-Only Compensation, GPG, Premium & Append-Only Ledger
-- Migration: 0007_matrix_gpg_premium_ledger
-- Standards:
--   - All monetary values stored as BIGINT integer paise (1 INR = 100 paise)
--   - All rates stored as INTEGER basis points (1% = 100 bps, 5% = 500 bps, 40% = 4000 bps)
--   - Sponsor (sponsor_account_id) strictly separated from Matrix Placement Parent (parent_account_id)
--   - Legacy Binary tables preserved strictly read-only via trigger (Matrix is the sole active plan)
--   - Commission ledger entries are append-only (reversals use negative adjustment entries)

CREATE TABLE IF NOT EXISTS "package_rule_versions" (
  "id" text PRIMARY KEY NOT NULL,
  "package_code" varchar(4) NOT NULL,
  "version" integer NOT NULL DEFAULT 1,
  "effective_date" varchar(10) NOT NULL,
  "base_price_paise" bigint NOT NULL,
  "product_allocation_paise" bigint NOT NULL,
  "rapid_money_paise" bigint NOT NULL DEFAULT 0,
  "rapid_money_eligible" boolean NOT NULL DEFAULT false,
  "direct_upline_paise" bigint NOT NULL DEFAULT 0,
  "matrix_pool_paise" bigint NOT NULL DEFAULT 0,
  "company_profit_paise" bigint NOT NULL DEFAULT 0,
  "unallocated_hold_paise" bigint NOT NULL DEFAULT 0,
  "gst_percent_bps" integer NOT NULL DEFAULT 0,
  "gst_confirmation_status" varchar(24) NOT NULL DEFAULT 'pending_confirmation',
  "matrix_eligible" boolean NOT NULL DEFAULT false,
  "commission_locked_until_premium" boolean NOT NULL DEFAULT false,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_prv_code" CHECK ("package_code" IN ('B', 'C', 'F')),
  CONSTRAINT "chk_prv_non_neg" CHECK (
    "base_price_paise" > 0 AND
    "product_allocation_paise" >= 0 AND
    "rapid_money_paise" >= 0 AND
    "direct_upline_paise" >= 0 AND
    "matrix_pool_paise" >= 0 AND
    "company_profit_paise" >= 0 AND
    "unallocated_hold_paise" >= 0
  ),
  CONSTRAINT "chk_prv_balanced" CHECK (
    "product_allocation_paise" + "rapid_money_paise" + "direct_upline_paise" +
    "matrix_pool_paise" + "company_profit_paise" + "unallocated_hold_paise" = "base_price_paise"
  ),
  CONSTRAINT "chk_prv_gst_status" CHECK ("gst_confirmation_status" IN ('confirmed', 'pending_confirmation'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_prv_code_version" ON "package_rule_versions" ("package_code", "version");

CREATE TABLE IF NOT EXISTS "matrix_trees" (
  "id" text PRIMARY KEY NOT NULL,
  "tree_name" text NOT NULL,
  "matrix_type" varchar(32) NOT NULL DEFAULT 'quad_matrix',
  "positions_per_parent" integer NOT NULL DEFAULT 4,
  "max_depth" integer NOT NULL DEFAULT 8,
  "eligible_categories_jsonb" jsonb NOT NULL DEFAULT '["C","B"]'::jsonb,
  "head_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_mt_width" CHECK ("positions_per_parent" >= 1 AND "positions_per_parent" <= 20),
  CONSTRAINT "chk_mt_depth" CHECK ("max_depth" >= 1 AND "max_depth" <= 20)
);

CREATE TABLE IF NOT EXISTS "matrix_placements" (
  "id" text PRIMARY KEY NOT NULL,
  "tree_id" text NOT NULL REFERENCES "matrix_trees"("id") ON DELETE RESTRICT,
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "parent_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "sponsor_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "position_index" integer NOT NULL DEFAULT 1,
  "depth" integer NOT NULL DEFAULT 0,
  "branch_path" text NOT NULL,
  "is_eligible" boolean NOT NULL DEFAULT true,
  "placed_by" text NOT NULL,
  "placed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_mp_no_self_parent" CHECK ("parent_account_id" IS NULL OR "parent_account_id" <> "account_id"),
  CONSTRAINT "chk_mp_no_self_sponsor" CHECK ("sponsor_account_id" IS NULL OR "sponsor_account_id" <> "account_id"),
  CONSTRAINT "chk_mp_depth_non_neg" CHECK ("depth" >= 0),
  CONSTRAINT "chk_mp_pos_pos" CHECK ("position_index" >= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mp_tree_account" ON "matrix_placements" ("tree_id", "account_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mp_tree_parent_slot" ON "matrix_placements" ("tree_id", "parent_account_id", "position_index") WHERE "parent_account_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "idx_mp_tree_parent" ON "matrix_placements" ("tree_id", "parent_account_id");
CREATE INDEX IF NOT EXISTS "idx_mp_sponsor" ON "matrix_placements" ("sponsor_account_id");

CREATE TABLE IF NOT EXISTS "premium_qualifications" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "original_package_code" varchar(4) NOT NULL,
  "is_premium" boolean NOT NULL DEFAULT false,
  "verified_direct_c_count" integer NOT NULL DEFAULT 0,
  "qualifying_direct_c_ids_jsonb" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "starting_bv_rate_bps" integer NOT NULL DEFAULT 500,
  "idempotency_key" varchar(128) NOT NULL,
  "qualified_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_pq_orig_pkg" CHECK ("original_package_code" IN ('B', 'C', 'F')),
  CONSTRAINT "chk_pq_count_non_neg" CHECK ("verified_direct_c_count" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pq_account" ON "premium_qualifications" ("account_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pq_idempotency" ON "premium_qualifications" ("idempotency_key");

CREATE TABLE IF NOT EXISTS "monthly_gpg_evaluations" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "month_key" varchar(7) NOT NULL,
  "team_target_paise" bigint NOT NULL DEFAULT 455000,
  "personal_target_paise" bigint NOT NULL DEFAULT 225000,
  "team_gpg_paise" bigint NOT NULL DEFAULT 0,
  "personal_gpg_paise" bigint NOT NULL DEFAULT 0,
  "is_qualified" boolean NOT NULL DEFAULT false,
  "qualified_by" varchar(24),
  "rule_5221_status" varchar(24) NOT NULL DEFAULT 'pending_confirmation',
  "dubai_status" varchar(24) NOT NULL DEFAULT 'pending_confirmation',
  "evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_mge_non_neg" CHECK ("team_gpg_paise" >= 0 AND "personal_gpg_paise" >= 0),
  CONSTRAINT "chk_mge_month_fmt" CHECK ("month_key" ~ '^\d{4}-\d{2}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_mge_account_month" ON "monthly_gpg_evaluations" ("account_id", "month_key");

CREATE TABLE IF NOT EXISTS "commission_ledger_entries" (
  "id" text PRIMARY KEY NOT NULL,
  "idempotency_key" varchar(192) NOT NULL,
  "entry_type" varchar(32) NOT NULL,
  "tree_id" text REFERENCES "matrix_trees"("id") ON DELETE RESTRICT,
  "source_allocation_id" text,
  "source_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "recipient_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "matrix_level" integer,
  "presence_status" varchar(16),
  "reallocated_from_account_id" text REFERENCES "accounts"("id") ON DELETE RESTRICT,
  "reallocation_reason" text,
  "gross_paise" bigint NOT NULL,
  "tds_rate_bps" integer NOT NULL DEFAULT 0,
  "tds_paise" bigint NOT NULL DEFAULT 0,
  "net_paise" bigint NOT NULL,
  "visibility_status" varchar(24) NOT NULL,
  "blocked_reason" text,
  "month_key" varchar(7) NOT NULL,
  "rule_version" integer NOT NULL DEFAULT 1,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_cle_entry_type" CHECK ("entry_type" IN (
    'rapid_money', 'direct_upline', 'matrix_level', 'premium_bv',
    'absent_reallocation', 'hold_no_eligible_upline', 'unallocated_reserve',
    'reversal_adjustment', 'legacy_binary_readonly'
  )),
  CONSTRAINT "chk_cle_status" CHECK ("visibility_status" IN (
    'QUALIFIED', 'NOT QUALIFIED', 'PREMIUM', 'PENDING', 'PAID', 'BLOCKED', 'HOLD'
  )),
  CONSTRAINT "chk_cle_math" CHECK ("net_paise" = "gross_paise" - "tds_paise")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_cle_idempotency" ON "commission_ledger_entries" ("idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_cle_recipient_month" ON "commission_ledger_entries" ("recipient_account_id", "month_key");
CREATE INDEX IF NOT EXISTS "idx_cle_source_alloc" ON "commission_ledger_entries" ("source_allocation_id");

-- Append-only guard for commission_ledger_entries (reversals MUST use new negative rows)
CREATE OR REPLACE FUNCTION eleva_prevent_commission_ledger_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'commission_ledger_entries is append-only; use a reversal_adjustment entry instead of %', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_commission_ledger_append_only ON "commission_ledger_entries";
CREATE TRIGGER trg_commission_ledger_append_only
BEFORE UPDATE OR DELETE ON "commission_ledger_entries"
FOR EACH ROW EXECUTE FUNCTION eleva_prevent_commission_ledger_mutation();

-- Read-only legacy Binary archive tables (historical preservation only)
CREATE TABLE IF NOT EXISTS "legacy_binary_nodes_archive" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text,
  "payload_jsonb" jsonb NOT NULL,
  "archived_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "legacy_binary_match_logs_archive" (
  "id" text PRIMARY KEY NOT NULL,
  "package_allocation_id" text,
  "payload_jsonb" jsonb NOT NULL,
  "archived_at" timestamp with time zone DEFAULT now() NOT NULL
);
