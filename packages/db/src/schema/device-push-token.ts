import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { organization } from "./auth";

/**
 * FCM registration token for a paired phone. Keyed by (org, user): one
 * device's token overwrites the previous one for that org+user pair,
 * which is enough until multiple devices per person is a real need.
 */
export const devicePushToken = pgTable(
	"device_push_token",
	{
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		userId: text("user_id").notNull(),
		pushToken: text("push_token").notNull(),
		createdAt: timestamp("created_at").notNull().defaultNow(),
		updatedAt: timestamp("updated_at")
			.notNull()
			.defaultNow()
			.$onUpdate(() => new Date()),
	},
	(t) => [primaryKey({ columns: [t.organizationId, t.userId] })],
);
