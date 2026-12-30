-- ELEVA TEXTILE PVT LTD — Migration 0014: Granular RBAC & Complete Append-Only Financial Ledgers
-- STRICTLY ADDITIVE: Does not drop, truncate, or modify any existing customer, order, matrix, or ledger record.

-- 1. Granular Backend RBAC columns on existing accounts table
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS admin_role_code varchar(40),
  ADD COLUMN IF NOT EXISTS permissions_jsonb jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_accounts_admin_role_code
  ON accounts (admin_role_code)
  WHERE admin_role_code IS NOT NULL;

-- 2. Calculation Batches (Versioned Admin payout calculation workflow)
CREATE TABLE IF NOT EXISTS calculation_batches (
  id text PRIMARY KEY,
  batch_code varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  month_key varchar(7) NOT NULL,
  engine_version varchar(64) NOT NULL,
  scope_type varchar(24) NOT NULL DEFAULT 'all_eligible',
  scope_account_id text REFERENCES accounts(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'computed' CHECK (status IN ('draft', 'computed', 'approved', 'rejected', 'paid', 'blocked')),
  total_members integer NOT NULL DEFAULT 0,
  total_gross_paise bigint NOT NULL DEFAULT 0,
  total_senior_override_paise bigint NOT NULL DEFAULT 0,
  total_company_reserve_paise bigint NOT NULL DEFAULT 0,
  total_tax_paise bigint NOT NULL DEFAULT 0,
  total_net_payable_paise bigint NOT NULL DEFAULT 0,
  rules_snapshot_jsonb jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary_jsonb jsonb NOT NULL DEFAULT '{}'::jsonb,
  blocked_reasons_jsonb jsonb NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key varchar(192) NOT NULL,
  created_by text NOT NULL,
  approved_by text,
  approved_at timestamptz,
  rejected_by text,
  rejected_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cb_batch_code ON calculation_batches (batch_code);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cb_idempotency ON calculation_batches (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_cb_env_month ON calculation_batches (environment, month_key);

-- 3. BV Ledger (Append-only — strictly unique per order dispatch sequence)
CREATE TABLE IF NOT EXISTS bv_ledger (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  source_allocation_id text REFERENCES package_purchase_allocations(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  dispatch_seq integer NOT NULL DEFAULT 1,
  month_key varchar(7) NOT NULL,
  bv_type varchar(32) NOT NULL DEFAULT 'order_dispatch',
  amount_paise bigint NOT NULL,
  eligible_qty integer NOT NULL DEFAULT 0,
  status varchar(24) NOT NULL DEFAULT 'posted',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES bv_ledger(id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bvl_tx_ref ON bv_ledger (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bvl_idempotency ON bv_ledger (idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bvl_env_order_seq
  ON bv_ledger (environment, order_id, dispatch_seq)
  WHERE order_id IS NOT NULL AND reversal_of_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_bvl_env_account_month ON bv_ledger (environment, account_id, month_key);

-- 4. Senior S 2% Override Ledger (Append-only)
CREATE TABLE IF NOT EXISTS senior_override_ledger (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  month_key varchar(7) NOT NULL,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  source_order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  source_income_entry_id text,
  lower_rank_account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  senior_account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  original_income_paise bigint NOT NULL,
  override_rate_bps integer NOT NULL DEFAULT 200,
  override_amount_paise bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES senior_override_ledger(id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sol_tx_ref ON senior_override_ledger (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sol_idempotency ON senior_override_ledger (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_sol_env_senior_month ON senior_override_ledger (environment, senior_account_id, month_key);

-- 5. Member Pending Income Ledger (Append-only)
CREATE TABLE IF NOT EXISTS member_pending_income (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  month_key varchar(7) NOT NULL,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  source_order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  source_allocation_id text REFERENCES package_purchase_allocations(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  income_type varchar(40) NOT NULL,
  gross_amount_paise bigint NOT NULL,
  senior_override_deducted_paise bigint NOT NULL DEFAULT 0,
  tax_deducted_paise bigint NOT NULL DEFAULT 0,
  net_amount_paise bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES member_pending_income(id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpi_tx_ref ON member_pending_income (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpi_idempotency ON member_pending_income (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_mpi_env_account_month ON member_pending_income (environment, account_id, month_key);

-- 6. Member Approved Income Ledger (Append-only)
CREATE TABLE IF NOT EXISTS member_approved_income (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  month_key varchar(7) NOT NULL,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  pending_income_id text REFERENCES member_pending_income(id) ON DELETE RESTRICT,
  source_order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'approved',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES member_approved_income(id) ON DELETE RESTRICT,
  approved_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mai_tx_ref ON member_approved_income (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mai_idempotency ON member_approved_income (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_mai_env_account_month ON member_approved_income (environment, account_id, month_key);

-- 7. Wallet Ledger (Append-only credits/debits)
CREATE TABLE IF NOT EXISTS wallet_ledger (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  source_order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  approved_income_id text REFERENCES member_approved_income(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  entry_direction varchar(12) NOT NULL CHECK (entry_direction IN ('credit', 'debit')),
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  balance_after_paise bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'posted',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wl_tx_ref ON wallet_ledger (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wl_idempotency ON wallet_ledger (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_wl_env_account ON wallet_ledger (environment, account_id);

-- 8. Token Balance Ledger (Append-only)
CREATE TABLE IF NOT EXISTS token_balance_ledger (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  month_key varchar(7) NOT NULL,
  source_order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  token_delta_paise bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'posted',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES token_balance_ledger(id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tbl_tx_ref ON token_balance_ledger (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tbl_idempotency ON token_balance_ledger (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_tbl_env_account_month ON token_balance_ledger (environment, account_id, month_key);

-- 9. Withdrawal / Final Settlement Ledger (Append-only)
CREATE TABLE IF NOT EXISTS withdrawal_settlement_ledger (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  wallet_ledger_id text REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  payment_method varchar(32) NOT NULL,
  payment_reference varchar(128) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'settled',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES withdrawal_settlement_ledger(id) ON DELETE RESTRICT,
  paid_by text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wsl_tx_ref ON withdrawal_settlement_ledger (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wsl_idempotency ON withdrawal_settlement_ledger (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_wsl_env_account ON withdrawal_settlement_ledger (environment, account_id);

-- 10. Tax Deduction Ledger (TDS / GST — Append-only)
CREATE TABLE IF NOT EXISTS tax_deduction_ledger (
  id text PRIMARY KEY,
  tx_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  month_key varchar(7) NOT NULL,
  account_id text REFERENCES accounts(id) ON DELETE RESTRICT,
  source_order_id text REFERENCES central_orders(id) ON DELETE RESTRICT,
  calculation_batch_id text REFERENCES calculation_batches(id) ON DELETE RESTRICT,
  tax_type varchar(16) NOT NULL CHECK (tax_type IN ('TDS', 'GST')),
  rate_bps integer NOT NULL,
  base_amount_paise bigint NOT NULL,
  tax_amount_paise bigint NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'recorded',
  idempotency_key varchar(192) NOT NULL,
  reversal_of_id text REFERENCES tax_deduction_ledger(id) ON DELETE RESTRICT,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tdl_tx_ref ON tax_deduction_ledger (tx_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tdl_idempotency ON tax_deduction_ledger (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_tdl_env_month_type ON tax_deduction_ledger (environment, month_key, tax_type);

-- 11. Append-only immutability triggers (financial history cannot be updated or deleted)
CREATE OR REPLACE FUNCTION eleva_block_financial_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Append-only financial ledger % cannot be modified or deleted. Insert a reversal entry instead.', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'bv_ledger',
    'senior_override_ledger',
    'member_pending_income',
    'member_approved_income',
    'wallet_ledger',
    'token_balance_ledger',
    'withdrawal_settlement_ledger',
    'tax_deduction_ledger',
    'company_reserve_ledger'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_append_only_%I ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_append_only_%I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION eleva_block_financial_mutation()',
      tbl,
      tbl
    );
  END LOOP;
END;
$$;
