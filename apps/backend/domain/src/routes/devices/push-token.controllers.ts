import { db } from "@reloop/db/client";
import { devicePushToken } from "@reloop/db/schema";
import { and, eq } from "drizzle-orm";

export async function savePushTokenController({
	organizationId,
	userId,
	pushToken,
}: {
	organizationId: string;
	userId: string;
	pushToken: string;
}) {
	const row = { pushToken };
	await db
		.insert(devicePushToken)
		.values({ organizationId, userId, ...row })
		.onConflictDoUpdate({
			target: [devicePushToken.organizationId, devicePushToken.userId],
			set: row,
		});
	return { ok: true as const };
}

export async function deletePushTokenController(owner: {
	organizationId: string;
	userId: string;
}) {
	await db
		.delete(devicePushToken)
		.where(
			and(
				eq(devicePushToken.organizationId, owner.organizationId),
				eq(devicePushToken.userId, owner.userId),
			),
		);
	return { ok: true as const };
}
