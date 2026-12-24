import { BusEvent, bus } from "@reloop/bus";
import { db } from "@reloop/db/client";
import { devicePushToken } from "@reloop/db/schema";
import { fcmConfigured, sendPush } from "@reloop/domain/lib/fcm";
import { eq } from "drizzle-orm";
import { log } from "evlog";

/**
 * Notifies every paired Android device in an organization when mail
 * arrives anywhere in it — not scoped to the mailbox's own user, since
 * mailboxes don't carry an owner column today. Good enough for a small
 * team; splitting per-mailbox is a later refinement, not done here.
 */
export async function initPushNotificationsSubscriber() {
	await bus.subscribe(BusEvent.INBOUND_EMAIL_RECEIVED, async (payload) => {
		if (!fcmConfigured()) return;
		const devices = await db.query.devicePushToken.findMany({
			where: eq(devicePushToken.organizationId, payload.organizationId),
		});
		if (devices.length === 0) return;

		const from = payload.fromName || payload.fromEmail;
		await Promise.all(
			devices.map((device) =>
				sendPush(device.pushToken, {
					title: from,
					body: payload.subject || "(no subject)",
				}),
			),
		);
		log.info({
			message: `Sent ${devices.length} push notification(s) for new mail`,
		});
	});
}
