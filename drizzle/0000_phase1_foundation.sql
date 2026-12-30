CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"store_id" text,
	"actor_type" varchar(24) NOT NULL,
	"actor_id" text NOT NULL,
	"actor_role" varchar(32) NOT NULL,
	"action" varchar(64) NOT NULL,
	"entity_type" varchar(64) NOT NULL,
	"entity_id" text NOT NULL,
	"before_jsonb" jsonb,
	"after_jsonb" jsonb,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "company_settings" (
	"id" text PRIMARY KEY DEFAULT 'main' NOT NULL,
	"business_name" text NOT NULL,
	"trading_name" text,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"default_gst_percent" numeric(5, 2) DEFAULT '12.00' NOT NULL,
	"default_store_id" text,
	"invoice_prefix" varchar(16) DEFAULT 'INV' NOT NULL,
	"pending_reservation_ttl_minutes" integer DEFAULT 1440 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_company_settings_gst_range" CHECK ("company_settings"."default_gst_percent" >= 0 AND "company_settings"."default_gst_percent" <= 100),
	CONSTRAINT "chk_company_settings_ttl_positive" CHECK ("company_settings"."pending_reservation_ttl_minutes" > 0),
	CONSTRAINT "chk_company_settings_currency_iso" CHECK (char_length("company_settings"."currency_code") = 3)
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"endpoint" varchar(128) NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"request_hash" char(64) NOT NULL,
	"status" varchar(24) NOT NULL,
	"response_status" integer,
	"response_body_jsonb" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "chk_idempotency_status" CHECK ("idempotency_keys"."status" IN ('in_progress', 'completed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "stores" (
	"id" text PRIMARY KEY NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"gst_pan_number" varchar(64),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_counters" (
	"counter_key" text PRIMARY KEY NOT NULL,
	"prefix" varchar(32) NOT NULL,
	"current_value" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_system_counters_non_negative" CHECK ("system_counters"."current_value" >= 0)
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_default_store_id_stores_id_fk" FOREIGN KEY ("default_store_id") REFERENCES "public"."stores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_audit_entity" ON "audit_logs" USING btree ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_store_time" ON "audit_logs" USING btree ("store_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_idempotency_actor_endpoint_key" ON "idempotency_keys" USING btree ("actor_id","endpoint","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_idempotency_expires" ON "idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_stores_code" ON "stores" USING btree ("code");--> statement-breakpoint
CREATE INDEX "idx_stores_active" ON "stores" USING btree ("is_active");