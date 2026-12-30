CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" text NOT NULL,
	"department" text,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_categories_code_trimmed" CHECK (btrim("categories"."code") <> '' AND "categories"."code" = btrim("categories"."code")),
	CONSTRAINT "chk_categories_name_trimmed" CHECK (btrim("categories"."name") <> '' AND "categories"."name" = btrim("categories"."name"))
);
--> statement-breakpoint
CREATE TABLE "import_batch_conflicts" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"entity_type" varchar(32) NOT NULL,
	"source_record_id" text NOT NULL,
	"conflict_key" text NOT NULL,
	"conflict_type" varchar(48) NOT NULL,
	"payload_jsonb" jsonb NOT NULL,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"resolution_payload_jsonb" jsonb,
	"resolution_note" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_import_conflicts_entity_type" CHECK ("import_batch_conflicts"."entity_type" IN ('category', 'product', 'product_variant', 'supplier', 'store_inventory')),
	CONSTRAINT "chk_import_conflicts_type" CHECK ("import_batch_conflicts"."conflict_type" IN ('missing_or_invalid_sku', 'duplicate_product_sku', 'duplicate_variant_sku', 'missing_category', 'missing_store_assignment', 'negative_or_invalid_stock', 'missing_or_ambiguous_purchase_cost', 'unverified_wholesale_price', 'missing_or_invalid_gst_rate', 'invalid_supplier_record')),
	CONSTRAINT "chk_import_conflicts_status" CHECK ("import_batch_conflicts"."status" IN ('pending', 'resolved_skip', 'resolved_manual', 'requeued')),
	CONSTRAINT "chk_import_conflicts_resolution_audit" CHECK ("import_batch_conflicts"."status" NOT IN ('resolved_skip', 'resolved_manual') OR ("import_batch_conflicts"."resolved_by" IS NOT NULL AND "import_batch_conflicts"."resolved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "import_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"source_backup_version" integer NOT NULL,
	"source_export_date" timestamp with time zone,
	"source_sha256" char(64) NOT NULL,
	"import_mode" varchar(16) NOT NULL,
	"status" varchar(24) NOT NULL,
	"target_store_id" text,
	"target_store_approved_by" text,
	"target_store_approved_at" timestamp with time zone,
	"worker_lock_key" bigint,
	"worker_instance_id" text,
	"heartbeat_at" timestamp with time zone,
	"imported_by" text NOT NULL,
	"conflict_count" integer DEFAULT 0 NOT NULL,
	"summary_jsonb" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "chk_import_batches_mode" CHECK ("import_batches"."import_mode" IN ('dry_run', 'commit')),
	CONSTRAINT "chk_import_batches_status" CHECK ("import_batches"."status" IN ('pending', 'dry_run_completed', 'conflicts_blocked', 'completed', 'failed')),
	CONSTRAINT "chk_import_batches_conflict_non_neg" CHECK ("import_batches"."conflict_count" >= 0),
	CONSTRAINT "chk_import_batches_store_approval" CHECK ("import_batches"."import_mode" <> 'commit' OR "import_batches"."target_store_id" IS NULL OR ("import_batches"."target_store_approved_by" IS NOT NULL AND "import_batches"."target_store_approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"sku" varchar(64) NOT NULL,
	"barcode" varchar(64),
	"size" varchar(32) NOT NULL,
	"color" varchar(48) NOT NULL,
	"design" varchar(64),
	"mrp_amount" numeric(14, 2),
	"mrp_needs_review" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_product_variants_sku_trimmed" CHECK (btrim("product_variants"."sku") <> '' AND "product_variants"."sku" = btrim("product_variants"."sku")),
	CONSTRAINT "chk_product_variants_mrp_non_neg" CHECK ("product_variants"."mrp_amount" IS NULL OR "product_variants"."mrp_amount" >= 0),
	CONSTRAINT "chk_product_variants_mrp_review" CHECK ("product_variants"."mrp_needs_review" = true OR "product_variants"."mrp_amount" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"sku" varchar(64) NOT NULL,
	"barcode" varchar(64),
	"name" text NOT NULL,
	"category_id" text NOT NULL,
	"brand" text,
	"manufacturer" text,
	"unit" varchar(24) DEFAULT 'pcs' NOT NULL,
	"pack_size_pieces" integer DEFAULT 1 NOT NULL,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"purchase_cost_amount" numeric(14, 2),
	"purchase_cost_needs_review" boolean DEFAULT true NOT NULL,
	"wholesale_price_amount" numeric(14, 2),
	"wholesale_price_needs_review" boolean DEFAULT true NOT NULL,
	"gst_rate_percent" numeric(5, 2),
	"gst_needs_review" boolean DEFAULT true NOT NULL,
	"hsn_code" varchar(16),
	"legacy_snapshot_jsonb" jsonb,
	"fabric" text,
	"design_style_code" text,
	"collection_occasion" text,
	"image_url" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_products_sku_trimmed" CHECK (btrim("products"."sku") <> '' AND "products"."sku" = btrim("products"."sku")),
	CONSTRAINT "chk_products_unit" CHECK ("products"."unit" IN ('pcs', 'packs', 'cartons', 'metres', 'rolls')),
	CONSTRAINT "chk_products_pack_size_pos" CHECK ("products"."pack_size_pieces" > 0),
	CONSTRAINT "chk_products_currency_iso" CHECK (char_length("products"."currency_code") = 3),
	CONSTRAINT "chk_products_purchase_cost_non_neg" CHECK ("products"."purchase_cost_amount" IS NULL OR "products"."purchase_cost_amount" >= 0),
	CONSTRAINT "chk_products_purchase_cost_review" CHECK ("products"."purchase_cost_needs_review" = true OR "products"."purchase_cost_amount" IS NOT NULL),
	CONSTRAINT "chk_products_wholesale_price_non_neg" CHECK ("products"."wholesale_price_amount" IS NULL OR "products"."wholesale_price_amount" >= 0),
	CONSTRAINT "chk_products_wholesale_price_review" CHECK ("products"."wholesale_price_needs_review" = true OR "products"."wholesale_price_amount" IS NOT NULL),
	CONSTRAINT "chk_products_gst_slab" CHECK ("products"."gst_rate_percent" IS NULL OR "products"."gst_rate_percent" IN (0.00, 5.00, 12.00, 18.00, 28.00)),
	CONSTRAINT "chk_products_gst_review" CHECK ("products"."gst_needs_review" = true OR "products"."gst_rate_percent" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" text PRIMARY KEY NOT NULL,
	"store_id" text NOT NULL,
	"variant_id" text NOT NULL,
	"movement_type" varchar(24) NOT NULL,
	"on_hand_delta" integer NOT NULL,
	"reserved_delta" integer NOT NULL,
	"on_hand_before" integer NOT NULL,
	"on_hand_after" integer NOT NULL,
	"reserved_before" integer NOT NULL,
	"reserved_after" integer NOT NULL,
	"reference_type" varchar(32) NOT NULL,
	"reference_id" text NOT NULL,
	"reason" text NOT NULL,
	"performed_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_stock_movements_type" CHECK ("stock_movements"."movement_type" IN ('opening_import', 'purchase', 'cash_sale', 'order_reserve', 'order_release', 'order_dispatch', 'damaged', 'adjustment')),
	CONSTRAINT "chk_stock_movements_non_negative" CHECK ("stock_movements"."on_hand_before" >= 0 AND "stock_movements"."on_hand_after" >= 0 AND "stock_movements"."reserved_before" >= 0 AND "stock_movements"."reserved_after" >= 0),
	CONSTRAINT "chk_stock_movements_reserved_lte_on_hand" CHECK ("stock_movements"."reserved_before" <= "stock_movements"."on_hand_before" AND "stock_movements"."reserved_after" <= "stock_movements"."on_hand_after"),
	CONSTRAINT "chk_stock_movements_math" CHECK ("stock_movements"."on_hand_after" = "stock_movements"."on_hand_before" + "stock_movements"."on_hand_delta" AND "stock_movements"."reserved_after" = "stock_movements"."reserved_before" + "stock_movements"."reserved_delta"),
	CONSTRAINT "chk_stock_movements_non_zero_delta" CHECK ("stock_movements"."on_hand_delta" <> 0 OR "stock_movements"."reserved_delta" <> 0),
	CONSTRAINT "chk_stock_movements_type_deltas" CHECK (("stock_movements"."movement_type" IN ('opening_import', 'purchase') AND "stock_movements"."on_hand_delta" > 0 AND "stock_movements"."reserved_delta" = 0) OR ("stock_movements"."movement_type" IN ('cash_sale', 'damaged') AND "stock_movements"."on_hand_delta" < 0 AND "stock_movements"."reserved_delta" = 0) OR ("stock_movements"."movement_type" = 'order_reserve' AND "stock_movements"."on_hand_delta" = 0 AND "stock_movements"."reserved_delta" > 0) OR ("stock_movements"."movement_type" = 'order_release' AND "stock_movements"."on_hand_delta" = 0 AND "stock_movements"."reserved_delta" < 0) OR ("stock_movements"."movement_type" = 'order_dispatch' AND "stock_movements"."on_hand_delta" < 0 AND "stock_movements"."reserved_delta" = "stock_movements"."on_hand_delta") OR ("stock_movements"."movement_type" = 'adjustment' AND "stock_movements"."on_hand_delta" <> 0 AND "stock_movements"."reserved_delta" = 0))
);
--> statement-breakpoint
CREATE TABLE "store_inventory" (
	"id" text PRIMARY KEY NOT NULL,
	"store_id" text NOT NULL,
	"variant_id" text NOT NULL,
	"on_hand_qty" integer DEFAULT 0 NOT NULL,
	"reserved_qty" integer DEFAULT 0 NOT NULL,
	"low_stock_threshold" integer DEFAULT 15 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_store_inventory_on_hand_non_neg" CHECK ("store_inventory"."on_hand_qty" >= 0),
	CONSTRAINT "chk_store_inventory_reserved_non_neg" CHECK ("store_inventory"."reserved_qty" >= 0),
	CONSTRAINT "chk_store_inventory_reserved_lte_on_hand" CHECK ("store_inventory"."reserved_qty" <= "store_inventory"."on_hand_qty"),
	CONSTRAINT "chk_store_inventory_threshold_non_neg" CHECK ("store_inventory"."low_stock_threshold" >= 0),
	CONSTRAINT "chk_store_inventory_version_pos" CHECK ("store_inventory"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" text PRIMARY KEY NOT NULL,
	"code" varchar(64),
	"name" text NOT NULL,
	"contact_person" text,
	"phone" varchar(32),
	"email" varchar(128),
	"gst_number" varchar(32),
	"city" text,
	"address" text,
	"supplier_category" text,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_suppliers_name_non_empty" CHECK (btrim("suppliers"."name") <> ''),
	CONSTRAINT "chk_suppliers_code_trimmed" CHECK ("suppliers"."code" IS NULL OR (btrim("suppliers"."code") <> '' AND "suppliers"."code" = btrim("suppliers"."code")))
);
--> statement-breakpoint
ALTER TABLE "import_batch_conflicts" ADD CONSTRAINT "import_batch_conflicts_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_target_store_id_stores_id_fk" FOREIGN KEY ("target_store_id") REFERENCES "public"."stores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_inventory" ADD CONSTRAINT "store_inventory_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_inventory" ADD CONSTRAINT "store_inventory_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_categories_code_norm" ON "categories" USING btree (lower(btrim("code")));--> statement-breakpoint
CREATE UNIQUE INDEX "uq_categories_name_norm" ON "categories" USING btree (lower(btrim("name")));--> statement-breakpoint
CREATE UNIQUE INDEX "uq_import_batch_conflict_dedup" ON "import_batch_conflicts" USING btree ("batch_id","entity_type","conflict_type","source_record_id","conflict_key");--> statement-breakpoint
CREATE INDEX "idx_import_conflicts_batch_status" ON "import_batch_conflicts" USING btree ("batch_id","status");--> statement-breakpoint
CREATE INDEX "idx_import_conflicts_key" ON "import_batch_conflicts" USING btree ("conflict_key");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_import_batches_active_commit_sha" ON "import_batches" USING btree ("source_sha256") WHERE "import_batches"."import_mode" = 'commit' AND "import_batches"."status" <> 'failed';--> statement-breakpoint
CREATE INDEX "idx_import_batches_sha_mode" ON "import_batches" USING btree ("source_sha256","import_mode");--> statement-breakpoint
CREATE INDEX "idx_import_batches_status" ON "import_batches" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_product_variants_sku_norm" ON "product_variants" USING btree (lower(btrim("sku")));--> statement-breakpoint
CREATE INDEX "idx_product_variants_product" ON "product_variants" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "idx_product_variants_mrp_review" ON "product_variants" USING btree ("mrp_needs_review");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_products_sku_norm" ON "products" USING btree (lower(btrim("sku")));--> statement-breakpoint
CREATE INDEX "idx_products_category" ON "products" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "idx_products_active" ON "products" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "idx_products_review_flags" ON "products" USING btree ("purchase_cost_needs_review","wholesale_price_needs_review","gst_needs_review");--> statement-breakpoint
CREATE INDEX "idx_stock_movements_store_variant" ON "stock_movements" USING btree ("store_id","variant_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_stock_movements_ref" ON "stock_movements" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_store_inventory_store_variant" ON "store_inventory" USING btree ("store_id","variant_id");--> statement-breakpoint
CREATE INDEX "idx_store_inventory_variant" ON "store_inventory" USING btree ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_suppliers_code_norm" ON "suppliers" USING btree (lower(btrim("code"))) WHERE "suppliers"."code" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_suppliers_name" ON "suppliers" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_suppliers_active" ON "suppliers" USING btree ("is_active");