-- ELEVA TEXTILE PVT LTD — Phase 3 Migration 0005: Append-Only Protection for package_limit_events
-- Enforces strictly immutable financial Package Limit history (blocks UPDATE, DELETE, TRUNCATE).

CREATE OR REPLACE FUNCTION "prevent_package_limit_events_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'package_limit_events is strictly append-only (% blocked); limit history records cannot be modified, deleted, or truncated', TG_OP
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_package_limit_events_no_update_delete" ON "package_limit_events";
--> statement-breakpoint
CREATE TRIGGER "trg_package_limit_events_no_update_delete"
  BEFORE UPDATE OR DELETE ON "package_limit_events"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_package_limit_events_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_package_limit_events_no_truncate" ON "package_limit_events";
--> statement-breakpoint
CREATE TRIGGER "trg_package_limit_events_no_truncate"
  BEFORE TRUNCATE ON "package_limit_events"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_package_limit_events_mutation"();
--> statement-breakpoint
REVOKE ALL ON TABLE "package_limit_events" FROM PUBLIC;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "package_limit_events" FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vanguard_app_runtime') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "package_limit_events" FROM "vanguard_app_runtime";
  END IF;
END
$$;
