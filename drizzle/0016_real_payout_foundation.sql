-- ELEVA TEXTILE PVT LTD — Migration 0016 (READY / NOT APPLIED TO LIVE CLOUD SQL)
-- Real Member Bank Payout Foundation:
--   1. member_bank_accounts (AES-256-GCM encrypted account/PAN, versioned re-verification)
--   2. payout_system_controls (DB-backed emergency payout stop & compliance flags)
--   3. payout_instructions (maker-checker instructions with immutable references)
--   4. payout_provider_events (signed webhook idempotency & audit log)
--   5. payout_reconciliation_records (6-way payable-to-settlement reconciliation)
--
-- IMPORTANT: Run on disposable staging PostgreSQL first. Never execute directly on
-- production without verified backup and explicit Owner approval.

CREATE TABLE IF NOT EXISTS member_bank_accounts (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  bank_version integer NOT NULL DEFAULT 1,
  account_holder_name text NOT NULL,
  bank_name text NOT NULL,
  ifsc_code varchar(11) NOT NULL,
  account_number_encrypted text NOT NULL,
  account_number_last4 varchar(4) NOT NULL,
  account_number_hash char(64) NOT NULL,
  pan_encrypted text,
  pan_last4 varchar(4),
  kyc_status varchar(24) NOT NULL DEFAULT 'pending', -- pending | verified | rejected
  kyc_reference text,
  verification_status varchar(24) NOT NULL DEFAULT 'unverified', -- unverified | verified | rejected
  verification_reference text,
  verified_by text,
  verified_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  updated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_mba_account UNIQUE (account_id)
);
CREATE INDEX IF NOT EXISTS idx_mba_verification_status ON member_bank_accounts(verification_status, kyc_status);

CREATE TABLE IF NOT EXISTS payout_system_controls (
  control_key varchar(64) PRIMARY KEY,
  is_enabled boolean NOT NULL DEFAULT false,
  reason text,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed emergency stop in safe paused state (no live payouts allowed).
INSERT INTO payout_system_controls (control_key, is_enabled, reason, updated_by)
VALUES ('emergency_payout_stop', false, 'Initial state; live payouts remain locked by ownerApproved=false & realPayoutsEnabled=false.', 'system')
ON CONFLICT (control_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS payout_instructions (
  id text PRIMARY KEY,
  instruction_ref varchar(96) NOT NULL,
  environment varchar(16) NOT NULL DEFAULT 'sandbox',
  withdrawal_request_id text NOT NULL REFERENCES withdrawal_settlement_ledger(id) ON DELETE RESTRICT,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  bank_account_id text NOT NULL REFERENCES member_bank_accounts(id) ON DELETE RESTRICT,
  bank_version integer NOT NULL,
  gross_amount_paise bigint NOT NULL,
  tds_amount_paise bigint NOT NULL DEFAULT 0,
  deductions_amount_paise bigint NOT NULL DEFAULT 0,
  net_payout_paise bigint NOT NULL,
  payment_method varchar(32) NOT NULL, -- imps | neft | rtgs | upi | bank_transfer
  provider_name varchar(64) NOT NULL,
  provider_txn_id varchar(128),
  idempotency_key varchar(192) NOT NULL,
  maker_id text NOT NULL,
  checker_id text,
  checker_approved_at timestamptz,
  compliance_status varchar(32) NOT NULL DEFAULT 'hold_pending_approval', -- clear | compliance_hold | hold_pending_approval
  compliance_reason text,
  status varchar(32) NOT NULL DEFAULT 'pending_checker', -- pending_checker | approved | processing | pending_confirmation | succeeded | failed | reversed | rejected | cancelled
  failure_reason text,
  reservation_released_at timestamptz,
  wallet_debit_ledger_id text REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
  settlement_ledger_id text REFERENCES withdrawal_settlement_ledger(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_pi_instruction_ref UNIQUE (instruction_ref),
  CONSTRAINT uq_pi_idempotency UNIQUE (idempotency_key),
  CONSTRAINT uq_pi_withdrawal UNIQUE (withdrawal_request_id),
  CONSTRAINT chk_pi_maker_checker CHECK (checker_id IS NULL OR checker_id <> maker_id),
  CONSTRAINT chk_pi_net_nonneg CHECK (net_payout_paise >= 0)
);
CREATE INDEX IF NOT EXISTS idx_pi_env_status ON payout_instructions(environment, status);
CREATE INDEX IF NOT EXISTS idx_pi_provider_txn ON payout_instructions(provider_name, provider_txn_id);

CREATE TABLE IF NOT EXISTS payout_provider_events (
  id text PRIMARY KEY,
  provider_name varchar(64) NOT NULL,
  provider_event_id varchar(192) NOT NULL,
  instruction_id text REFERENCES payout_instructions(id) ON DELETE RESTRICT,
  event_type varchar(64) NOT NULL,
  signature_valid boolean NOT NULL,
  payload_sha256 char(64) NOT NULL,
  payload_jsonb jsonb NOT NULL,
  processing_outcome varchar(64) NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_ppe_provider_event UNIQUE (provider_name, provider_event_id)
);
CREATE INDEX IF NOT EXISTS idx_ppe_instruction ON payout_provider_events(instruction_id);

CREATE TABLE IF NOT EXISTS payout_reconciliation_records (
  id text PRIMARY KEY,
  reconciliation_run_id varchar(96) NOT NULL,
  environment varchar(16) NOT NULL,
  instruction_id text REFERENCES payout_instructions(id) ON DELETE RESTRICT,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  approved_payable_paise bigint NOT NULL,
  reserved_paise bigint NOT NULL,
  instruction_net_paise bigint NOT NULL,
  provider_status varchar(40),
  settlement_report_paise bigint,
  wallet_settled_paise bigint NOT NULL,
  match_status varchar(40) NOT NULL, -- matched | pending_provider | exception_mismatch | exception_missing_settlement | exception_unconfirmed
  exception_reason text,
  reconciled_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_prr_run ON payout_reconciliation_records(reconciliation_run_id);
CREATE INDEX IF NOT EXISTS idx_prr_status ON payout_reconciliation_records(match_status);
