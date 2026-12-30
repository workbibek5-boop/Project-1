-- Migration 0010: Customer Temporary Password Expiry & Single-Use Enforcement
-- Non-destructive additive migration: extends `accounts` without modifying migrations 0000–0009
-- or touching any existing customer, payment, order, matrix, or financial ledger records.

ALTER TABLE "accounts"
  ADD COLUMN IF NOT EXISTS "temp_password_expires_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "temp_password_used_at" timestamp with time zone;

CREATE INDEX IF NOT EXISTS "idx_accounts_temp_pwd_expires"
  ON "accounts" ("temp_password_expires_at")
  WHERE "temp_password_expires_at" IS NOT NULL;
