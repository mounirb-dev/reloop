import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { organization } from "./auth";

/**
 * A cloud account the organization linked with one click (self-hosted).
 * aws: `keyId` is the access key id, `secretEnc` its secret.
 * cloudflare: `keyId` is empty and `secretEnc` the OAuth refresh token, or
 *   `keyId` is "api-token" and `secretEnc` a pasted API token.
 * `secretEnc` is always written with `encryptSecretStrict`.
 */
export const cloudConnection = pgTable(
	"cloud_connection",
	{
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		provider: text("provider", { enum: ["aws", "cloudflare"] }).notNull(),
		keyId: text("key_id").notNull().default(""),
		secretEnc: text("secret_enc").notNull(),
		region: text("region"),
		createdAt: timestamp("created_at").notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.organizationId, t.provider] })],
);
