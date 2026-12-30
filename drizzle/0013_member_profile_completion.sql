-- Migration 0013: Member First-Login Profile Completion Fields
-- Strictly additive & non-destructive: preserves migrations 0000–0012 and all existing records.
-- Enables server-verified first-login workflow: temp password -> forced password change -> profile completion -> dashboard.

ALTER TABLE "accounts"
  ADD COLUMN IF NOT EXISTS "address" text,
  ADD COLUMN IF NOT EXISTS "city" varchar(120),
  ADD COLUMN IF NOT EXISTS "state" varchar(120),
  ADD COLUMN IF NOT EXISTS "postal_code" varchar(24),
  ADD COLUMN IF NOT EXISTS "alternate_phone" varchar(32),
  ADD COLUMN IF NOT EXISTS "nominee_name" text,
  ADD COLUMN IF NOT EXISTS "profile_completed_at" timestamp with time zone;

CREATE INDEX IF NOT EXISTS "idx_accounts_profile_completed"
  ON "accounts" ("profile_completed_at")
  WHERE "role" = 'customer';
