CREATE TABLE IF NOT EXISTS "cloud_connection" (
	"organization_id" text NOT NULL,
	"provider" text NOT NULL,
	"key_id" text DEFAULT '' NOT NULL,
	"secret_enc" text NOT NULL,
	"region" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "cloud_connection_organization_id_provider_pk" PRIMARY KEY("organization_id","provider"),
	CONSTRAINT "cloud_connection_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action
);
