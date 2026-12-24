import { createPrivateKey, createSign } from "node:crypto";
import { log } from "evlog";

/**
 * Sends a push through Firebase Cloud Messaging's HTTP v1 API, signing a
 * short-lived Google OAuth token from a service-account key — no extra
 * Google client library, just the two HTTPS calls this needs.
 *
 * Configure with FIREBASE_SERVICE_ACCOUNT_JSON: the whole key file Firebase
 * gives you (Project settings → Service accounts → Generate new private
 * key), as one line of JSON in the server's .env, or that file in base64,
 * which survives any form or shell. Unset: fcmConfigured()
 * is false and sendPush() is a no-op (fail-open, like the spam scanner).
 */

type ServiceAccount = {
	client_email: string;
	private_key: string;
	project_id: string;
};

let serviceAccount: ServiceAccount | null | undefined;

function loadServiceAccount(): ServiceAccount | null {
	if (serviceAccount !== undefined) return serviceAccount;
	const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
	if (!raw) {
		serviceAccount = null;
		return null;
	}
	try {
		const json = raw.trim().startsWith("{")
			? raw
			: Buffer.from(raw, "base64").toString("utf8");
		const parsed = JSON.parse(json) as ServiceAccount;
		serviceAccount =
			parsed.client_email && parsed.private_key && parsed.project_id
				? parsed
				: null;
	} catch {
		serviceAccount = null;
	}
	if (!serviceAccount) {
		log.error({
			message:
				"FIREBASE_SERVICE_ACCOUNT_JSON is not a Firebase key file: phones get no notifications",
		});
	}
	return serviceAccount;
}

export function fcmConfigured(): boolean {
	return loadServiceAccount() !== null;
}

function base64url(input: Buffer | string): string {
	return Buffer.from(input)
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(account: ServiceAccount): Promise<string> {
	if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
		return cachedToken.value;
	}
	const now = Math.floor(Date.now() / 1000);
	const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const claims = base64url(
		JSON.stringify({
			iss: account.client_email,
			scope: "https://www.googleapis.com/auth/firebase.messaging",
			aud: "https://oauth2.googleapis.com/token",
			iat: now,
			exp: now + 3600,
		}),
	);
	const signer = createSign("RSA-SHA256");
	signer.update(`${header}.${claims}`);
	const signature = base64url(
		signer.sign(createPrivateKey(account.private_key)),
	);
	const assertion = `${header}.${claims}.${signature}`;

	const response = await fetch("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion,
		}),
	});
	if (!response.ok) {
		throw new Error(`Google token exchange failed: ${response.status}`);
	}
	const data = (await response.json()) as {
		access_token: string;
		expires_in: number;
	};
	cachedToken = {
		value: data.access_token,
		expiresAt: Date.now() + data.expires_in * 1000,
	};
	return cachedToken.value;
}

export async function sendPush(
	pushToken: string,
	notification: { title: string; body: string },
): Promise<void> {
	const account = loadServiceAccount();
	if (!account) return; // not configured: silently a no-op, never breaks mail delivery
	try {
		const accessToken = await getAccessToken(account);
		const response = await fetch(
			`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${accessToken}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					// Data only: the app draws it on its own channel, open or closed.
					// High priority wakes a phone that is asleep.
					message: {
						token: pushToken,
						data: notification,
						android: { priority: "HIGH" },
					},
				}),
			},
		);
		if (!response.ok) {
			log.warn({
				message: `FCM send failed: ${response.status} ${await response.text()}`,
			});
		}
	} catch (error) {
		log.warn({
			message: `FCM send error: ${error instanceof Error ? error.message : String(error)}`,
		});
	}
}
