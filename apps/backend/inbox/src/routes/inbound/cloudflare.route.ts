import { createHash, timingSafeEqual } from "node:crypto";
import { Elysia } from "elysia";
import { inboxConfig } from "../../inbox.config";
import { receiveInboundEmailController } from "../../lib/receive-inbound-email";
import { scanForSpam } from "../../lib/spam-scan";

/** Cloudflare Email Routing's own inbound limit. */
const MAX_BYTES = 25 * 1024 * 1024;
/** A shorter secret is too guessable for a public endpoint. */
const MIN_SECRET_LENGTH = 32;

export function secretMatches(given: string | null, expected: string): boolean {
	if (!given || expected.length < MIN_SECRET_LENGTH) return false;
	const digest = (value: string) => createHash("sha256").update(value).digest();
	return timingSafeEqual(digest(given), digest(expected));
}

/**
 * Receives mail from a Cloudflare Email Worker, so the server needs no open
 * port 25. The body is the raw RFC 822 message.
 */
export const cloudflareInboundRoute = new Elysia({
	name: "CloudflareInboundRoute",
}).post(
	"/v1/inbound/cloudflare",
	async ({ request, set }) => {
		const secret = request.headers.get("x-inbound-secret");
		if (!secretMatches(secret, inboxConfig.CLOUDFLARE_INBOUND_SECRET)) {
			set.status = 401;
			return { message: "Unauthorized" };
		}

		const recipient = request.headers.get("x-envelope-to")?.trim();
		if (!recipient) {
			set.status = 400;
			return { message: "Missing x-envelope-to" };
		}

		const declared = Number(request.headers.get("content-length") ?? 0);
		const raw = declared > MAX_BYTES ? null : await request.arrayBuffer();
		if (!raw || raw.byteLength > MAX_BYTES) {
			set.status = 413;
			return { message: "Message too large" };
		}

		const verdict = await scanForSpam(
			inboxConfig.RSPAMD_URL,
			new TextDecoder().decode(raw),
			recipient,
		);
		if (verdict.reject) {
			set.status = 403;
			return { message: "Message rejected as spam" };
		}

		return receiveInboundEmailController(verdict.raw, recipient);
	},
	{ parse: "none" },
);
