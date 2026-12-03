ALTER TABLE "orders" ADD COLUMN "reserved_until" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "canceled_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "reserved_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_status_reserved_until_idx" ON "orders" ("status","reserved_until");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_stock_quantity_non_negative" CHECK ("stock_quantity" >= 0);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_reserved_quantity_non_negative" CHECK ("reserved_quantity" >= 0);