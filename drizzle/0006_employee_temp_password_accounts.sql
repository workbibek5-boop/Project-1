-- Migration 0006: Simple Admin-Created Employee Accounts & Forced First-Login Password Change
-- Non-destructive migration: extends existing `accounts` and `auth_sessions` tables.
-- Preserves all existing customer, admin, order, inventory, and audit records.

ALTER TABLE "accounts"
  ADD COLUMN IF NOT EXISTS "employee_id" varchar(64),
  ADD COLUMN IF NOT EXISTS "username" varchar(64),
  ADD COLUMN IF NOT EXISTS "department" varchar(120),
  ADD COLUMN IF NOT EXISTS "employee_role" varchar(120),
  ADD COLUMN IF NOT EXISTS "must_change_password" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "created_by" text,
  ADD COLUMN IF NOT EXISTS "last_login_at" timestamp with time zone;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_accounts_employee_id_norm"
  ON "accounts" (upper(btrim("employee_id")))
  WHERE "employee_id" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_accounts_username_norm"
  ON "accounts" (lower(btrim("username")))
  WHERE "username" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_accounts_must_change_password"
  ON "accounts" ("must_change_password");

ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "chk_accounts_role";
ALTER TABLE "accounts"
  ADD CONSTRAINT "chk_accounts_role"
  CHECK ("role" IN ('customer', 'admin', 'employee'));

ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "chk_accounts_status";
ALTER TABLE "accounts"
  ADD CONSTRAINT "chk_accounts_status"
  CHECK ("status" IN ('pending_activation', 'active_pending_password_change', 'active', 'inactive', 'suspended', 'rejected', 'archived'));

ALTER TABLE "auth_sessions" DROP CONSTRAINT IF EXISTS "chk_auth_sessions_role";
ALTER TABLE "auth_sessions"
  ADD CONSTRAINT "chk_auth_sessions_role"
  CHECK ("role" IN ('customer', 'admin', 'employee'));
