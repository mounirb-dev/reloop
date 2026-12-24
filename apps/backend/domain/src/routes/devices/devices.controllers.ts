import { createHash, randomBytes } from "node:crypto";
import { db } from "@reloop/db/client";
import * as schema from "@reloop/db/schema";
import { domainConfig } from "@reloop/domain/domain.config";
import { redis } from "@reloop/domain/lib/redis";
import { eq } from "drizzle-orm";
import { createError } from "evlog";

type Owner = { organizationId: string; userId: string };

const TOKEN_TTL_SECONDS = 10 * 60; // the QR expires after 10 minutes
const PAIRING_PREFIX = "device-pairing:";

const baseUrl = () => domainConfig.BASE_URL.replace(/\/+$/, "");

const fail = (status: number, message: string) =>
	createError({ status, message, why: message });

/**
 * Not certificate pinning: just a short, stable string so a user who
 * scans the QR with a second app (or reads it out loud) can sanity-check
 * they are pairing with the Reloop they think they are.
 */
function instanceFingerprint(): string {
	return createHash("sha256").update(baseUrl()).digest("hex").slice(0, 16);
}

export async function startPairingController(owner: Owner) {
	const token = randomBytes(32).toString("hex");
	await redis.setStrict(`${PAIRING_PREFIX}${token}`, owner, TOKEN_TTL_SECONDS);
	return {
		// Matches reloop-android's QrPayload (pair_url, fingerprint) exactly;
		// see mounirb-dev/reloop-android:src-tauri/src/pairing.rs.
		pair_url: `${baseUrl()}/api/domain/v1/devices/pairing/${token}`,
		fingerprint: instanceFingerprint(),
		expiresInSeconds: TOKEN_TTL_SECONDS,
	};
}

export async function completePairingController(
	token: string,
	body: { deviceName: string; devicePublicKey?: string },
) {
	const owner = await redis.getAndDelete<Owner>(`${PAIRING_PREFIX}${token}`);
	if (!owner) {
		throw fail(401, "This QR code expired. Show a new one in Reloop.");
	}

	const keyName = `Android — ${body.deviceName.slice(0, 80) || "device"}`;
	const response = await fetch(
		`${domainConfig.API_KEY_INTERNAL_BASE_URL || baseUrl()}/api/api-key/v1/internal`,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"x-internal-secret": domainConfig.RELOOP_INTERNAL_SECRET,
				"x-user-id": owner.userId,
				"x-organization-id": owner.organizationId,
			},
			body: JSON.stringify({ name: keyName }),
		},
	);
	if (!response.ok) {
		throw fail(502, "Couldn't finish pairing: the key service refused.");
	}
	const created = (await response.json()) as { id?: string; key?: string };
	if (!created.key || !created.id) {
		throw fail(502, "Couldn't finish pairing: no key was returned.");
	}

	// The phone has no session to ask who it belongs to, and it needs the
	// account e-mail to open mailboxes locked with the sign-in password.
	const [account] = await db
		.select({
			id: schema.user.id,
			email: schema.user.email,
			name: schema.user.name,
		})
		.from(schema.user)
		.where(eq(schema.user.id, owner.userId))
		.limit(1);
	const [organization] = await db
		.select({ name: schema.organization.name })
		.from(schema.organization)
		.where(eq(schema.organization.id, owner.organizationId))
		.limit(1);
	if (!account || !organization) {
		throw fail(401, "The account that showed this QR code is gone.");
	}

	return {
		status: "approved" as const,
		apiToken: created.key,
		apiKeyId: created.id,
		baseUrl: baseUrl(),
		organizationId: owner.organizationId,
		organizationName: organization.name,
		user: account,
	};
}
