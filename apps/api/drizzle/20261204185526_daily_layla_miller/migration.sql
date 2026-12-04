CREATE TYPE "fulfillment_status" AS ENUM('pending', 'processing', 'shipped', 'delivered', 'canceled');--> statement-breakpoint
CREATE TYPE "payment_status" AS ENUM('awaiting_payment', 'paid', 'failed', 'refunded', 'partially_refunded', 'disputed');--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text DEFAULT 'stripe' NOT NULL,
	"status" "payment_status" DEFAULT 'awaiting_payment'::"payment_status" NOT NULL,
	"amount" numeric(10,2) NOT NULL,
	"currency" text DEFAULT 'brl' NOT NULL,
	"payment_method" text,
	"installments_count" integer DEFAULT 1 NOT NULL,
	"installment_amount" numeric(10,2),
	"stripe_checkout_session_id" text UNIQUE,
	"stripe_payment_intent_id" text UNIQUE,
	"stripe_charge_id" text,
	"stripe_refund_id" text,
	"refunded_amount" numeric(10,2) DEFAULT '0',
	"idempotency_key" text UNIQUE,
	"failure_reason" text,
	"paid_at" timestamp,
	"refunded_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stripe_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"event_id" text NOT NULL UNIQUE,
	"event_type" text NOT NULL,
	"processed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_status" "payment_status" DEFAULT 'awaiting_payment'::"payment_status" NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "fulfillment_status" "fulfillment_status" DEFAULT 'pending'::"fulfillment_status" NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tracking_code" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "installments_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "installment_amount" numeric(10,2);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_stripe_customer_id_key" UNIQUE("stripe_customer_id");--> statement-breakpoint
CREATE INDEX "payments_order_id_idx" ON "payments" ("order_id");--> statement-breakpoint
CREATE INDEX "payments_user_id_idx" ON "payments" ("user_id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;