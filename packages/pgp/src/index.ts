/**
 * OpenPGP helpers shared by the browser and the backend.
 *
 * The private key only ever leaves the browser passphrase-protected, and the
 * passphrase never leaves it at all. The backend uses public keys only.
 */
import * as openpgp from "openpgp";
import PostalMime from "postal-mime";

export const MIN_PASSPHRASE_LENGTH = 12;

const MESSAGE_BEGIN = "-----BEGIN PGP MESSAGE-----";
const MESSAGE_END = "-----END PGP MESSAGE-----";
const HTML_PREFIX = "Content-Type: text/html; charset=utf-8\n\n";

export const ENCRYPTED_PREVIEW = "Encrypted message";

export type PrivateKey = openpgp.PrivateKey;

export type SignatureStatus = "verified" | "unsigned" | "unverified";

export interface MailContent {
	text: string;
	html?: string;
}

/** True when `value` is exactly one armored PGP message and nothing else. */
export function isPgpMessage(value: string | null | undefined): boolean {
	const body = (value ?? "").trim();
	return (
		body.startsWith(MESSAGE_BEGIN) &&
		body.endsWith(MESSAGE_END) &&
		body.indexOf(MESSAGE_BEGIN, 1) === -1
	);
}

/** True when `value` contains an armored message, e.g. after instructions. */
export function extractPgpMessage(value: string): string | null {
	const start = value.indexOf(MESSAGE_BEGIN);
	const end = value.indexOf(MESSAGE_END, start);
	if (start === -1 || end === -1) return null;
	return value.slice(start, end + MESSAGE_END.length);
}

export function previewText(value: string, length = 200): string {
	return value.trimStart().startsWith(MESSAGE_BEGIN)
		? ENCRYPTED_PREVIEW
		: value.substring(0, length);
}

export async function generateMailboxKey(input: {
	email: string;
	name?: string | null;
	passphrase: string;
}) {
	if (input.passphrase.length < MIN_PASSPHRASE_LENGTH) {
		throw new Error(
			`The passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters`,
		);
	}
	const { privateKey, publicKey } = await openpgp.generateKey({
		type: "ecc",
		curve: "curve25519Legacy",
		userIDs: [{ email: input.email, name: input.name || undefined }],
		passphrase: input.passphrase,
		format: "armored",
		// Argon2 makes guessing the passphrase of a stolen key far more costly.
		config: { s2kType: openpgp.enums.s2k.argon2, aeadProtect: true },
	});
	const parsed = await openpgp.readKey({ armoredKey: publicKey });
	return {
		publicKey,
		encryptedPrivateKey: privateKey,
		fingerprint: parsed.getFingerprint(),
	};
}

export async function unlockPrivateKey(
	encryptedPrivateKey: string,
	passphrase: string,
): Promise<PrivateKey> {
	return openpgp.decryptKey({
		privateKey: await openpgp.readPrivateKey({
			armoredKey: encryptedPrivateKey,
		}),
		passphrase,
	});
}

/** Reads back `PrivateKey.armor()` of an unlocked key. */
export async function readUnlockedKey(armoredKey: string): Promise<PrivateKey> {
	const key = await openpgp.readPrivateKey({ armoredKey });
	if (!key.isDecrypted()) throw new Error("The key is still locked");
	return key;
}

/**
 * Validate an uploaded key pair. Rejects a private key that is not
 * passphrase-protected, so the server can never end up holding a usable one.
 */
export async function inspectKeyPair(
	publicKey: string,
	encryptedPrivateKey: string,
) {
	const pub = await openpgp.readKey({ armoredKey: publicKey });
	if (pub.isPrivate()) throw new Error("publicKey contains a private key");
	await pub.getEncryptionKey();

	const priv = await openpgp.readPrivateKey({
		armoredKey: encryptedPrivateKey,
	});
	const packets = [priv.keyPacket, ...priv.subkeys.map((s) => s.keyPacket)];
	for (const packet of packets) {
		if ((packet as openpgp.SecretKeyPacket).isDecrypted() !== false) {
			throw new Error("The private key is not passphrase-protected");
		}
	}
	if (priv.getFingerprint() !== pub.getFingerprint()) {
		throw new Error("The public and private keys do not match");
	}
	return { fingerprint: pub.getFingerprint() };
}

function serialize(content: MailContent): string {
	return content.html ? `${HTML_PREFIX}${content.html}` : content.text;
}

async function deserialize(data: string): Promise<MailContent> {
	const normalized = data.replace(/\r\n/g, "\n");
	if (!normalized.startsWith(HTML_PREFIX)) {
		// PGP/MIME senders (Proton, Thunderbird) encrypt a whole MIME entity.
		// Its attachments are not surfaced yet.
		if (!/^content-type:\s*(multipart|text)\//i.test(normalized)) {
			return { text: data };
		}
		const mime = await PostalMime.parse(data);
		const html = mime.html || undefined;
		return { text: mime.text?.trim() || htmlToText(html ?? ""), html };
	}
	const html = normalized.slice(HTML_PREFIX.length);
	return { text: htmlToText(html), html };
}

function htmlToText(html: string): string {
	return html
		.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
		.replace(/<br\s*\/?>|<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
		.replace(/<[^>]*>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

const readKeys = (armored: string[]) =>
	Promise.all(armored.map((armoredKey) => openpgp.readKey({ armoredKey })));

export async function encryptContent(
	content: MailContent,
	recipientPublicKeys: string[],
	signingKey?: PrivateKey,
): Promise<string> {
	if (recipientPublicKeys.length === 0) {
		throw new Error("No recipient keys to encrypt to");
	}
	return openpgp.encrypt({
		message: await openpgp.createMessage({ text: serialize(content) }),
		encryptionKeys: await readKeys(recipientPublicKeys),
		signingKeys: signingKey,
		// Hide recipient key IDs so a Bcc is not revealed to the others.
		wildcard: true,
	});
}

export async function decryptContent(
	armored: string,
	privateKey: PrivateKey,
	senderPublicKeys: string[] = [],
): Promise<MailContent & { signature: SignatureStatus }> {
	const { data, signatures } = await openpgp.decrypt({
		message: await openpgp.readMessage({ armoredMessage: armored }),
		decryptionKeys: privateKey,
		verificationKeys: await readKeys(senderPublicKeys),
	});
	let signature: SignatureStatus = "unsigned";
	if (signatures.length > 0) {
		signature = "unverified";
		for (const sig of signatures) {
			if (await sig.verified.catch(() => false)) signature = "verified";
		}
	}
	return { ...(await deserialize(data as string)), signature };
}

/**
 * For recipients without a PGP key: whoever knows the password can read it.
 * `ownPublicKeys` keep the sender's copy readable with their own key. `comment`
 * travels unencrypted in the armor header, for reading instructions.
 */
export async function encryptWithPassword(
	content: MailContent,
	password: string,
	options: {
		ownPublicKeys?: string[];
		signingKey?: PrivateKey;
		comment?: string;
	} = {},
): Promise<string> {
	if (password.length < MIN_PASSPHRASE_LENGTH) {
		throw new Error(
			`The message password needs at least ${MIN_PASSPHRASE_LENGTH} characters`,
		);
	}
	return openpgp.encrypt({
		message: await openpgp.createMessage({ text: serialize(content) }),
		passwords: [password],
		encryptionKeys: await readKeys(options.ownPublicKeys ?? []),
		signingKeys: options.signingKey,
		config: options.comment
			? { showComment: true, commentString: options.comment }
			: undefined,
	});
}

export async function decryptWithPassword(
	armored: string,
	password: string,
): Promise<MailContent> {
	const { data } = await openpgp.decrypt({
		message: await openpgp.readMessage({ armoredMessage: armored }),
		passwords: [password],
	});
	return deserialize(data as string);
}

/** Validate a public key someone outside this server handed us. */
export async function inspectPublicKey(publicKey: string) {
	const key = await openpgp.readKey({ armoredKey: publicKey });
	if (key.isPrivate()) {
		throw new Error("That is a private key, ask for the public one");
	}
	// Throws for expired, revoked or sign-only keys.
	await key.getEncryptionKey();
	return {
		fingerprint: key.getFingerprint(),
		// Re-armored from the parsed key, so only one key is ever stored.
		publicKey: key.armor(),
	};
}

export { deriveLoginKeys, type LoginKeys } from "./login-keys";
export { openLinkPayload, sealPrivateKeyFor } from "./secure-link";
