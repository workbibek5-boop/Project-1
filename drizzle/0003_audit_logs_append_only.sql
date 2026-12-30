-- Vanguard Wholesale — Phase 1/2 Hardening Migration 0003: Append-Only Protection for audit_logs
-- Purpose:
--   - Enforce strictly append-only immutability on "audit_logs" (blocks UPDATE, DELETE, and TRUNCATE).
--   - Distinct function & trigger names from migration 0002 (stock_movements immutability).
--   - Executes atomically inside Drizzle's migration transaction; all DDL/DCL statements are PostgreSQL-transactional.
-- Security & Role Separation Requirement:
--   - Migration MUST execute under the privileged table-owner role (SQL_ADMIN_USER, e.g. "vanguard_migrator").
--   - Runtime application role (SQL_USER, e.g. "vanguard_app_runtime") MUST be NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT,
--     must NOT own "audit_logs", and should only hold GRANT SELECT, INSERT ON TABLE "audit_logs".
--   - PostgreSQL superusers and table owners can bypass/disable triggers; strict role separation prevents runtime bypass.

CREATE OR REPLACE FUNCTION "prevent_audit_logs_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is strictly append-only (% blocked); audit trail entries cannot be modified, deleted, or truncated', TG_OP
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_audit_logs_no_update_delete" ON "audit_logs";
--> statement-breakpoint
CREATE TRIGGER "trg_audit_logs_no_update_delete"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_audit_logs_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_audit_logs_no_truncate" ON "audit_logs";
--> statement-breakpoint
CREATE TRIGGER "trg_audit_logs_no_truncate"
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_audit_logs_mutation"();
--> statement-breakpoint
REVOKE ALL ON TABLE "audit_logs" FROM PUBLIC;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vanguard_app_runtime') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM "vanguard_app_runtime";
  END IF;
END
$$;