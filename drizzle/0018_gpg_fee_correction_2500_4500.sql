-- ============================================================================
-- Migration 0018: GPG Fee Default Correction (₹2,001/₹4,001 -> ₹2,500/₹4,500)
-- STATUS: PREPARED ONLY — DO NOT APPLY TO PRODUCTION WITHOUT OWNER SIGN-OFF
-- Preserves ALL historical rows in monthly_gpg_evaluations and gpg_renewals.
-- Updates ONLY column defaults for future rows.
-- ============================================================================

ALTER TABLE "monthly_gpg_evaluations"
  ALTER COLUMN "personal_target_paise" SET DEFAULT 250000;

ALTER TABLE "monthly_gpg_evaluations"
  ALTER COLUMN "team_target_paise" SET DEFAULT 450000;

ALTER TABLE "gpg_renewal_config"
  ALTER COLUMN "personal_cost_paise" SET DEFAULT 250000;

ALTER TABLE "gpg_renewal_config"
  ALTER COLUMN "team_cost_paise" SET DEFAULT 450000;
