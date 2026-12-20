DROP INDEX "template_usage_unique";--> statement-breakpoint
DROP INDEX "templates_single_default";--> statement-breakpoint
ALTER TABLE "template_usage" ALTER COLUMN "owner_id" SET DEFAULT '';--> statement-breakpoint
UPDATE "template_usage" SET "owner_id" = '' WHERE "owner_id" IS NULL;--> statement-breakpoint
ALTER TABLE "template_usage" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ALTER COLUMN "owner_id" SET DEFAULT '';--> statement-breakpoint
UPDATE "templates" SET "owner_id" = '' WHERE "owner_id" IS NULL;--> statement-breakpoint
ALTER TABLE "templates" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "brand_profiles" ADD COLUMN "owner_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "owner_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "owner_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "template_usage_unique" ON "template_usage" USING btree ("owner_id","template_key","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "templates_single_default" ON "templates" USING btree ("owner_id") WHERE "templates"."is_default" = true;