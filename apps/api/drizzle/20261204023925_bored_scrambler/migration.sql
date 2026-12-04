CREATE TABLE "favorites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL UNIQUE,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "favorite_items" DROP CONSTRAINT "favorite_items_user_id_users_id_fkey";--> statement-breakpoint
DROP INDEX "favorite_items_user_product_idx";--> statement-breakpoint
ALTER TABLE "favorite_items" ADD COLUMN "favorite_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite_items" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "favorite_items" DROP COLUMN "user_id";--> statement-breakpoint
CREATE UNIQUE INDEX "favorite_items_favorite_product_idx" ON "favorite_items" ("favorite_id","product_id");--> statement-breakpoint
ALTER TABLE "favorite_items" ADD CONSTRAINT "favorite_items_favorite_id_favorites_id_fkey" FOREIGN KEY ("favorite_id") REFERENCES "favorites"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;