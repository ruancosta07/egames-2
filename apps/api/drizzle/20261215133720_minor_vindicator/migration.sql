ALTER TABLE "user_addresses" DROP CONSTRAINT "user_addresses_user_id_key";--> statement-breakpoint
ALTER TABLE "user_addresses" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "user_addresses" ADD COLUMN "recipient_name" text;--> statement-breakpoint
ALTER TABLE "user_addresses" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_addresses" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "cpf" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;