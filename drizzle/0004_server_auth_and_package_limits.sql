-- ELEVA TEXTILE PVT LTD — Phase 3 Migration 0004: Authoritative Server Auth, Sessions, Orders & Package Limit Ledger
-- Non-destructive additive migration: creates new tables only; zero alterations or drops on Phase 1/2 tables.

CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_number" varchar(64) NOT NULL,
	"role" varchar(16) DEFAULT 'customer' NOT NULL,
	"full_name" text NOT NULL,
	"business_name" text,
	"phone" varchar(32) NOT NULL,
	"email" varchar(128),
	"package_category" varchar(8) DEFAULT 'C' NOT NULL,
	"pricing_category" varchar(8) DEFAULT 'cat1' NOT NULL,
	"tree_line_head_code" varchar(64),
	"tree_line_alphabet" varchar(8),
	"payment_verified" boolean DEFAULT false NOT NULL,
	"payment_verified_at" timestamp with time zone,
	"payment_verified_by" text,
	"payment_reference" text,
	"password_hash" text,
	"password_updated_at" timestamp with time zone,
	"legacy_migration_required" boolean DEFAULT false NOT NULL,
	"activation_code_hash" text,
	"activation_expires_at" timestamp with time zone,
	"status" varchar(24) DEFAULT 'pending_activation' NOT NULL,
	"approval_status" varchar(16) DEFAULT 'pending' NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_accounts_role" CHECK ("accounts"."role" IN ('customer', 'admin')),
	CONSTRAINT "chk_accounts_package_cat" CHECK ("accounts"."package_category" IN ('C', 'B', 'F')),
	CONSTRAINT "chk_accounts_pricing_cat" CHECK ("accounts"."pricing_category" IN ('cat1', 'cat2', 'cat3')),
	CONSTRAINT "chk_accounts_status" CHECK ("accounts"."status" IN ('pending_activation', 'active', 'suspended', 'rejected', 'archived')),
	CONSTRAINT "chk_accounts_approval_status" CHECK ("accounts"."approval_status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" char(64) NOT NULL,
	"account_id" text NOT NULL,
	"role" varchar(16) NOT NULL,
	"csrf_token_hash" char(64) NOT NULL,
	"ip_address" varchar(64),
	"user_agent" text,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_auth_sessions_role" CHECK ("auth_sessions"."role" IN ('customer', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "auth_rate_limits" (
	"bucket_key" text PRIMARY KEY NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_auth_rate_limits_count_non_neg" CHECK ("auth_rate_limits"."attempt_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_category_prices" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"pricing_category" varchar(8) NOT NULL,
	"unit_price_amount" numeric(14, 2) NOT NULL,
	"gst_rate_percent" numeric(5, 2),
	"max_order_quantity" integer,
	"purchase_limit_cap_amount" numeric(14, 2),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_pcp_pricing_cat" CHECK ("product_category_prices"."pricing_category" IN ('cat1', 'cat2', 'cat3')),
	CONSTRAINT "chk_pcp_unit_price_non_neg" CHECK ("product_category_prices"."unit_price_amount" >= 0),
	CONSTRAINT "chk_pcp_gst_range" CHECK ("product_category_prices"."gst_rate_percent" IS NULL OR ("product_category_prices"."gst_rate_percent" >= 0 AND "product_category_prices"."gst_rate_percent" <= 100)),
	CONSTRAINT "chk_pcp_max_qty_pos" CHECK ("product_category_prices"."max_order_quantity" IS NULL OR "product_category_prices"."max_order_quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "customer_entitlements" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"package_category" varchar(8) NOT NULL,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"approved_limit_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"used_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"reserved_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"max_total_quantity" integer,
	"used_quantity" integer DEFAULT 0 NOT NULL,
	"reserved_quantity" integer DEFAULT 0 NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"renewal_period" varchar(16) DEFAULT 'none' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ent_package_cat" CHECK ("customer_entitlements"."package_category" IN ('C', 'B', 'F')),
	CONSTRAINT "chk_ent_non_neg_amounts" CHECK ("customer_entitlements"."approved_limit_amount" >= 0 AND "customer_entitlements"."used_amount" >= 0 AND "customer_entitlements"."reserved_amount" >= 0),
	CONSTRAINT "chk_ent_within_approved_limit" CHECK ("customer_entitlements"."approved_limit_amount" = 0 OR ("customer_entitlements"."used_amount" + "customer_entitlements"."reserved_amount" <= "customer_entitlements"."approved_limit_amount")),
	CONSTRAINT "chk_ent_non_neg_qty" CHECK ("customer_entitlements"."used_quantity" >= 0 AND "customer_entitlements"."reserved_quantity" >= 0),
	CONSTRAINT "chk_ent_within_qty_limit" CHECK ("customer_entitlements"."max_total_quantity" IS NULL OR ("customer_entitlements"."used_quantity" + "customer_entitlements"."reserved_quantity" <= "customer_entitlements"."max_total_quantity")),
	CONSTRAINT "chk_ent_version_pos" CHECK ("customer_entitlements"."version" >= 1),
	CONSTRAINT "chk_ent_renewal_period" CHECK ("customer_entitlements"."renewal_period" IN ('monthly', 'quarterly', 'annual', 'none'))
);
--> statement-breakpoint
CREATE TABLE "central_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"order_number" varchar(64) NOT NULL,
	"idempotency_key" varchar(128),
	"account_id" text NOT NULL,
	"package_category" varchar(8) NOT NULL,
	"pricing_category" varchar(8) NOT NULL,
	"status" varchar(24) DEFAULT 'Pending' NOT NULL,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"subtotal_amount" numeric(14, 2) NOT NULL,
	"gst_amount" numeric(14, 2) NOT NULL,
	"grand_total_amount" numeric(14, 2) NOT NULL,
	"reserved_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"reserved_quantity" integer DEFAULT 0 NOT NULL,
	"dispatched_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"dispatched_quantity" integer DEFAULT 0 NOT NULL,
	"shipping_address" text NOT NULL,
	"contact_phone" varchar(32) NOT NULL,
	"customer_notes" text,
	"rejection_reason" text,
	"closed_reason" text,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"dispatched_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_central_orders_status" CHECK ("central_orders"."status" IN ('Pending', 'Approved', 'Partially Dispatched', 'Dispatched', 'Closed', 'Rejected', 'Cancelled')),
	CONSTRAINT "chk_central_orders_amounts_non_neg" CHECK ("central_orders"."subtotal_amount" >= 0 AND "central_orders"."gst_amount" >= 0 AND "central_orders"."grand_total_amount" >= 0 AND "central_orders"."reserved_amount" >= 0 AND "central_orders"."dispatched_amount" >= 0),
	CONSTRAINT "chk_central_orders_qty_non_neg" CHECK ("central_orders"."reserved_quantity" >= 0 AND "central_orders"."dispatched_quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "central_order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"product_id" text NOT NULL,
	"variant_id" text,
	"sku" varchar(64) NOT NULL,
	"product_name" text NOT NULL,
	"size" varchar(32) NOT NULL,
	"color" varchar(48) NOT NULL,
	"requested_qty" integer NOT NULL,
	"approved_qty" integer DEFAULT 0 NOT NULL,
	"dispatched_qty" integer DEFAULT 0 NOT NULL,
	"unit_price_amount" numeric(14, 2) NOT NULL,
	"gst_rate_percent" numeric(5, 2) NOT NULL,
	"line_subtotal_amount" numeric(14, 2) NOT NULL,
	"line_gst_amount" numeric(14, 2) NOT NULL,
	"line_total_amount" numeric(14, 2) NOT NULL,
	CONSTRAINT "chk_coi_req_qty_pos" CHECK ("central_order_items"."requested_qty" > 0),
	CONSTRAINT "chk_coi_approved_qty_non_neg" CHECK ("central_order_items"."approved_qty" >= 0),
	CONSTRAINT "chk_coi_dispatched_qty_non_neg" CHECK ("central_order_items"."dispatched_qty" >= 0),
	CONSTRAINT "chk_coi_amounts_non_neg" CHECK ("central_order_items"."unit_price_amount" >= 0 AND "central_order_items"."line_subtotal_amount" >= 0 AND "central_order_items"."line_gst_amount" >= 0 AND "central_order_items"."line_total_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "package_limit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"entitlement_id" text NOT NULL,
	"order_id" text,
	"account_id" text NOT NULL,
	"event_type" varchar(32) NOT NULL,
	"amount_involved" numeric(14, 2) NOT NULL,
	"qty_involved" integer DEFAULT 0 NOT NULL,
	"prev_approved_amount" numeric(14, 2) NOT NULL,
	"prev_used_amount" numeric(14, 2) NOT NULL,
	"prev_reserved_amount" numeric(14, 2) NOT NULL,
	"new_approved_amount" numeric(14, 2) NOT NULL,
	"new_used_amount" numeric(14, 2) NOT NULL,
	"new_reserved_amount" numeric(14, 2) NOT NULL,
	"actor_id" text NOT NULL,
	"actor_role" varchar(16) NOT NULL,
	"reference_id" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_pkg_limit_events_type" CHECK ("package_limit_events"."event_type" IN ('LIMIT_CONFIGURED', 'LIMIT_RESERVED', 'LIMIT_ADJUSTED', 'LIMIT_RELEASED', 'LIMIT_DEDUCTED', 'LIMIT_PARTIAL_DISPATCHED', 'LIMIT_REMAINING_CLOSED')),
	CONSTRAINT "chk_pkg_limit_events_non_neg_amt" CHECK ("package_limit_events"."amount_involved" >= 0),
	CONSTRAINT "chk_pkg_limit_events_actor_role" CHECK ("package_limit_events"."actor_role" IN ('customer', 'admin', 'system'))
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_category_prices" ADD CONSTRAINT "product_category_prices_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_entitlements" ADD CONSTRAINT "customer_entitlements_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_orders" ADD CONSTRAINT "central_orders_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_order_items" ADD CONSTRAINT "central_order_items_order_id_central_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."central_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_order_items" ADD CONSTRAINT "central_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_order_items" ADD CONSTRAINT "central_order_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_limit_events" ADD CONSTRAINT "package_limit_events_entitlement_id_customer_entitlements_id_fk" FOREIGN KEY ("entitlement_id") REFERENCES "public"."customer_entitlements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_limit_events" ADD CONSTRAINT "package_limit_events_order_id_central_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."central_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_limit_events" ADD CONSTRAINT "package_limit_events_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_accounts_user_number_norm" ON "accounts" USING btree (upper(btrim("user_number")));--> statement-breakpoint
CREATE INDEX "idx_accounts_role_status" ON "accounts" USING btree ("role","status");--> statement-breakpoint
CREATE INDEX "idx_accounts_payment_verified" ON "accounts" USING btree ("payment_verified");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_auth_sessions_token_hash" ON "auth_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "idx_auth_sessions_account" ON "auth_sessions" USING btree ("account_id","revoked_at");--> statement-breakpoint
CREATE INDEX "idx_auth_sessions_expires" ON "auth_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_auth_rate_limits_locked" ON "auth_rate_limits" USING btree ("locked_until");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_product_cat_price" ON "product_category_prices" USING btree ("product_id","pricing_category");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_customer_entitlements_account_pkg" ON "customer_entitlements" USING btree ("account_id","package_category");--> statement-breakpoint
CREATE INDEX "idx_customer_entitlements_account" ON "customer_entitlements" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_central_orders_number" ON "central_orders" USING btree ("order_number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_central_orders_account_idem" ON "central_orders" USING btree ("account_id","idempotency_key") WHERE "central_orders"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_central_orders_account_status" ON "central_orders" USING btree ("account_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_central_order_items_order" ON "central_order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_pkg_limit_events_account" ON "package_limit_events" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_pkg_limit_events_order" ON "package_limit_events" USING btree ("order_id");
