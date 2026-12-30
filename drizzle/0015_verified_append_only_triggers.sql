-- ELEVA TEXTILE PVT LTD — Phase 1A Migration 0015 (PREPARED ONLY — NOT EXECUTED ON LIVE CLOUD SQL)
-- P004: Consolidated, Idempotent Append-Only Trigger & Least-Privilege Protection
--
-- SAFETY NOTICE:
--   - DO NOT run against live Cloud SQL during Phase 1A.
--   - Verify first on an isolated staging/test PostgreSQL database under a privileged migration role.
--   - This script is 100% idempotent (safe to re-run without duplicate triggers or modifying data).
--   - Does NOT INSERT, UPDATE, DELETE, or ALTER any historical ledger rows or constraints.
--
-- AUTHORIZED CORRECTION MECHANISM:
--   - Immutable ledger rows may NEVER be edited or deleted.
--   - Any correction or recovery MUST be posted as a NEW append-only adjustment/reversal entry
--     referencing the original record via `reversal_of_id` (or equivalent compensating reference)
--     with a unique `idempotency_key`, authorized actor identity, and audit trail entry.
--
-- ROLE SEPARATION REQUIREMENT:
--   - Execute this migration as table owner / DBA migration role.
--   - Application runtime role (e.g., `eleva_app_runtime`, `vanguard_app_runtime`) MUST be
--     NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT and must NOT own the protected tables.

CREATE OR REPLACE FUNCTION eleva_block_immutable_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Append-only ledger table "%" is immutable (% blocked). Insert an authorized reversal or adjustment entry instead.',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

DO $$
DECLARE
  tbl text;
  immutable_tables text[] := ARRAY[
    'stock_movements',
    'audit_logs',
    'package_limit_events',
    'commission_ledger_entries',
    'company_reserve_ledger',
    'bv_ledger',
    'senior_override_ledger',
    'member_pending_income',
    'member_approved_income',
    'wallet_ledger',
    'token_balance_ledger',
    'withdrawal_settlement_ledger',
    'tax_deduction_ledger'
  ];
  app_role text;
  runtime_roles text[] := ARRAY['eleva_app_runtime', 'vanguard_app_runtime'];
BEGIN
  FOREACH tbl IN ARRAY immutable_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NULL THEN
      RAISE NOTICE 'Skipping missing table public.% (not present in this database).', tbl;
      CONTINUE;
    END IF;

    -- 1. Row-level UPDATE / DELETE guard (idempotent)
    EXECUTE format('DROP TRIGGER IF EXISTS trg_append_only_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_append_only_%I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION eleva_block_immutable_ledger_mutation()',
      tbl,
      tbl
    );

    -- 2. Statement-level TRUNCATE guard (idempotent)
    EXECUTE format('DROP TRIGGER IF EXISTS trg_no_truncate_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_no_truncate_%I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION eleva_block_immutable_ledger_mutation()',
      tbl,
      tbl
    );

    -- 3. Remove mutating privileges from PUBLIC
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM PUBLIC', tbl);

    -- 4. Remove mutating privileges from known least-privilege runtime roles if present
    FOREACH app_role IN ARRAY runtime_roles LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
        EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM %I', tbl, app_role);
      END IF;
    END LOOP;
  END LOOP;
END;
$$;
