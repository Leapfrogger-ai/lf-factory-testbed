ALTER TABLE "check_in_answers" ALTER COLUMN "answered_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "commits" ALTER COLUMN "created_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "commits" ALTER COLUMN "updated_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "email_sends" ALTER COLUMN "created_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "created_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "plans" ALTER COLUMN "created_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "suggestions" ALTER COLUMN "created_at" DROP DEFAULT;