-- =============================================================================
-- ELEVA TEXTILE PVT LTD — Additive Migration 0011
-- Approved 4x4 Matrix (8-level structure / L1–L5 36% payout),
-- 12-Duke Head Tree Selection, Mutually Exclusive GPG, Whole Team BV Bonus (Option A),
-- Rank Challenge History, Incremental Upgrade Ledger, Package Product Piece Limits,
-- Gated Duke Extra, and 200,000+ Member Scale Indexes.
--
-- Strictly additive: preserves migrations 0000–0010 and all historical rows.
-- =============================================================================

-- 1. 12-Duke Head Member Tree columns on matrix_placements
ALTER TABLE matrix_placements
  ADD COLUMN IF NOT EXISTS is_head_member boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS head_sequence integer,
  ADD COLUMN IF NOT EXISTS head_confirmed_by text,
  ADD COLUMN IF NOT EXISTS head_confirmed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_matrix_placements_heads
  ON matrix_placements (tree_id, is_head_member, head_sequence)
  WHERE is_head_member = true;

-- Prefix index optimized for 200,000+ member subtree BV aggregation
CREATE INDEX IF NOT EXISTS idx_matrix_placements_branch_prefix
  ON matrix_placements (tree_id, branch_path text_pattern_ops);

-- 2. Mutually exclusive GPG columns on gpg_renewals (Personal OR Team OR None)
ALTER TABLE gpg_renewals
  ADD COLUMN IF NOT EXISTS active_gpg_type text NOT NULL DEFAULT 'none'
    CHECK (active_gpg_type IN ('none', 'personal', 'team')),
  ADD COLUMN IF NOT EXISTS renewal_amount_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gpg_rate_bps integer NOT NULL DEFAULT 4100,
  ADD COLUMN IF NOT EXISTS gpg_gross_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gpg_tds_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gpg_net_paise bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transaction_ref text,
  ADD COLUMN IF NOT EXISTS grace_until timestamptz;

CREATE INDEX IF NOT EXISTS idx_gpg_renewals_type_month
  ON gpg_renewals (month_key, active_gpg_type);

-- 3. Immutable monthly Rank Challenge History (Pre-Marg, Marg, Pre-Duke, Duke)
CREATE TABLE IF NOT EXISTS member_rank_challenge_history (
  id text PRIMARY KEY,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL,
  month_key text NOT NULL,
  rank_target text NOT NULL CHECK (rank_target IN ('Pre-Marg', 'Marg', 'Pre-Duke', 'Duke')),
  metric_type text NOT NULL CHECK (metric_type IN ('direct_members', 'rolling_3m_bv')),
  required_value bigint NOT NULL,
  achieved_value bigint NOT NULL DEFAULT 0,
  remaining_value bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('achieved', 'pending', 'failed')),
  achieved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment, account_id, month_key, rank_target)
);

CREATE INDEX IF NOT EXISTS idx_rank_challenge_account_month
  ON member_rank_challenge_history (account_id, month_key);

-- 4. Whole Team Business Volume Bonus Ledger — Option A ONLY (Whole Team BV x 1%)
CREATE TABLE IF NOT EXISTS whole_team_bv_bonus_ledger (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL,
  month_key text NOT NULL,
  whole_team_bv_paise bigint NOT NULL,
  rate_bps integer NOT NULL DEFAULT 100,
  gross_paise bigint NOT NULL,
  tds_bps integer NOT NULL DEFAULT 1000,
  tds_paise bigint NOT NULL,
  net_paise bigint NOT NULL,
  funding_status text NOT NULL DEFAULT 'blocked_pending_funding'
    CHECK (funding_status IN ('payable', 'blocked_pending_funding', 'paid')),
  funding_source_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wtbv_bonus_account_month
  ON whole_team_bv_bonus_ledger (account_id, month_key);

-- 5. Gated Duke Extra Evaluation Ledger (DISABLED for live payout until funded & approved)
CREATE TABLE IF NOT EXISTS duke_extra_runs (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL,
  period_key text NOT NULL,
  eligible_total_team_bv_paise bigint NOT NULL,
  rate_bps integer NOT NULL DEFAULT 100,
  gross_paise bigint NOT NULL,
  tds_bps integer NOT NULL DEFAULT 1000,
  tds_paise bigint NOT NULL,
  net_paise bigint NOT NULL,
  approval_status text NOT NULL DEFAULT 'disabled_pending_approval'
    CHECK (approval_status IN ('disabled_pending_approval', 'approved', 'paid')),
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Persistent Package-Wise Product Limits (Piece-Level Restrictions)
CREATE TABLE IF NOT EXISTS package_product_limits (
  id text PRIMARY KEY,
  package_code text NOT NULL CHECK (package_code IN ('F', 'B', 'C')),
  product_id text NOT NULL,
  product_name text NOT NULL,
  sku text NOT NULL,
  variant_key text NOT NULL DEFAULT 'ALL',
  max_quantity_pcs integer NOT NULL CHECK (max_quantity_pcs >= 0),
  unit_label text NOT NULL DEFAULT 'pcs',
  is_active boolean NOT NULL DEFAULT true,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (package_code, product_id, variant_key)
);

-- 7. Incremental Package Upgrade Ledger (F->B, F->C, B->C anti-double-counting)
CREATE TABLE IF NOT EXISTS package_upgrade_events (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL,
  from_package text NOT NULL CHECK (from_package IN ('F', 'B')),
  to_package text NOT NULL CHECK (to_package IN ('B', 'C')),
  previous_bv_paise bigint NOT NULL,
  target_bv_paise bigint NOT NULL,
  incremental_bv_paise bigint NOT NULL,
  incremental_product_paise bigint NOT NULL DEFAULT 0,
  incremental_direct_paise bigint NOT NULL DEFAULT 0,
  incremental_rebate_paise bigint NOT NULL DEFAULT 0,
  incremental_level_pool_paise bigint NOT NULL DEFAULT 0,
  payment_reference text,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
