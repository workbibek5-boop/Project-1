-- Vanguard Wholesale — Phase 2 Append-Only Protection for stock_movements
-- Enforces immutable stock movement ledger at PostgreSQL trigger + privilege levels.
-- Note: Migration must execute under privileged table-owner role (SQL_ADMIN_USER),
-- distinct from least-privilege runtime role (SQL_USER: NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT).
-- PostgreSQL superusers and table owners can bypass triggers; keep migration & runtime roles strictly separated.

CREATE OR REPLACE FUNCTION "prevent_stock_movements_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is strictly append-only (% blocked); insert a new adjustment movement instead', TG_OP
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_stock_movements_no_update_delete" ON "stock_movements";
--> statement-breakpoint
CREATE TRIGGER "trg_stock_movements_no_update_delete"
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_stock_movements_mutation"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_stock_movements_no_truncate" ON "stock_movements";
--> statement-breakpoint
CREATE TRIGGER "trg_stock_movements_no_truncate"
  BEFORE TRUNCATE ON "stock_movements"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "prevent_stock_movements_mutation"();
--> statement-breakpoint
REVOKE ALL ON TABLE "stock_movements" FROM PUBLIC;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "stock_movements" FROM PUBLIC;