CREATE TABLE IF NOT EXISTS "device_push_token" (
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"push_token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "device_push_token_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id"),
	CONSTRAINT "device_push_token_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action
);
