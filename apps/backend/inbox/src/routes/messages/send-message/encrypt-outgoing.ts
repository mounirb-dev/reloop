import { encryptContent } from "@reloop/pgp";
import { createError } from "evlog";
import { lookupPublicKeysController } from "../../pgp/pgp.controllers";

const bareAddress = (value: string) =>
	(value.match(/<([^<>]+)>/)?.[1] ?? value).trim().toLowerCase();

const list = (value?: string | string[]) =>
	value === undefined ? [] : Array.isArray(value) ? value : [value];

/**
 * `encrypt: true` on the send endpoint. The API caller has already given us the
 * plaintext; what this guarantees is that only ciphertext is stored or sent.
 */
export async function encryptOutgoing(
	organizationId: string,
	body: {
		mailboxId: string;
		to: string | string[];
		cc?: string | string[];
		bcc?: string | string[];
		text?: string;
		html?: string;
		attachments?: unknown[];
	},
): Promise<{ text: string; html: undefined }> {
	const fail = (message: string, fix: string) =>
		createError({ status: 422, message, why: message, fix });

	if (body.attachments?.length) {
		throw fail("Attachments cannot be encrypted yet", "Remove them");
	}
	const recipients = [
		...new Set(
			[...list(body.to), ...list(body.cc), ...list(body.bcc)].map(bareAddress),
		),
	];
	const { keys } = await lookupPublicKeysController(organizationId, recipients);
	const found = new Set(keys.map((k) => k.email.toLowerCase()));
	const missing = recipients.filter((r) => !found.has(r));
	if (missing.length > 0) {
		throw fail(
			`No encryption key for ${missing.join(", ")}`,
			"Add their public key, or encrypt with a password on your side and send the armored message as text",
		);
	}
	// Outside this server only the plain text is readable by mail clients.
	const content = {
		text: body.text ?? "",
		html: keys.some((k) => k.external) ? undefined : body.html,
	};
	const text = await encryptContent(
		content,
		keys.map((k) => k.publicKey),
	);
	return { text, html: undefined };
}
