/**
 * Browser side of mailbox encryption. Unlocked private keys live in this
 * module's memory; those the sign-in secret opens are also kept in the vault,
 * because opening one takes seconds on a phone. Nothing here ever sends a
 * passphrase or a decrypted key anywhere.
 */
import {
	decryptContent,
	encryptContent,
	encryptWithPassword,
	generateMailboxKey,
	isPgpMessage,
	type MailContent,
	type PrivateKey,
	readUnlockedKey,
	unlockPrivateKey,
} from "@reloop/pgp";
import { loadSealed, saveSealed } from "#/features/auth/vault";
import { apiFetch } from "./api-fetch";
import { getEncryptOnSend } from "./encrypt-preference";

export type MailboxKey =
	| { enabled: false }
	| {
			enabled: true;
			publicKey: string;
			encryptedPrivateKey: string;
			fingerprint: string;
	  };

const unlocked = new Map<string, PrivateKey>();

export const getUnlockedKey = (mailboxId: string) => unlocked.get(mailboxId);
export const lockMailbox = (mailboxId: string) => {
	unlocked.delete(mailboxId);
	openedBodies.clear();
};

/** Always asks the server, and throws if it cannot, so callers fail closed. */
export async function fetchMailboxKey(mailboxId: string): Promise<MailboxKey> {
	const res = await apiFetch(`/api/inbox/v1/pgp/keys/${mailboxId}`);
	if (!res.ok) throw new Error("Could not check the mailbox encryption status");
	return (await res.json()) as MailboxKey;
}

/**
 * What the server said last time, to show the mailbox while asking again. Only
 * for reading: whatever sends mail calls `fetchMailboxKey`.
 */
export async function keptMailboxKey(
	mailboxId: string,
): Promise<MailboxKey | null> {
	const kept = await loadSealed(`mailbox:${mailboxId}`);
	return kept ? (JSON.parse(kept) as MailboxKey) : null;
}

export const keepMailboxKey = (mailboxId: string, key: MailboxKey) =>
	saveSealed(`mailbox:${mailboxId}`, JSON.stringify(key)).catch(() => {});

export async function createMailboxKey(
	mailboxId: string,
	email: string,
	passphrase: string,
) {
	const { publicKey, encryptedPrivateKey } = await generateMailboxKey({
		email,
		passphrase,
	});
	const res = await apiFetch(`/api/inbox/v1/pgp/keys/${mailboxId}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ publicKey, encryptedPrivateKey }),
	});
	if (!res.ok) throw new Error("Could not save the encryption key");
	unlocked.set(
		mailboxId,
		await unlockPrivateKey(encryptedPrivateKey, passphrase),
	);
}

export async function unlockMailbox(
	mailboxId: string,
	encryptedPrivateKey: string,
	passphrase: string,
) {
	unlocked.set(
		mailboxId,
		await unlockPrivateKey(encryptedPrivateKey, passphrase),
	);
}

const keyRecord = (mailboxId: string, fingerprint: string) =>
	`key:${mailboxId}:${fingerprint}`;

/**
 * Open a mailbox with the sign-in secret, or straight from the vault when that
 * was done before. One with its own passphrase is never kept, and stays locked.
 */
export async function unlockWithVault(
	mailboxId: string,
	key: { encryptedPrivateKey: string; fingerprint: string },
	secret: string,
) {
	const record = keyRecord(mailboxId, key.fingerprint);
	const kept = await loadSealed(record);
	const ready = kept && (await readUnlockedKey(kept).catch(() => null));
	if (ready) {
		unlocked.set(mailboxId, ready);
		return;
	}
	const opened = await unlockPrivateKey(key.encryptedPrivateKey, secret);
	unlocked.set(mailboxId, opened);
	void saveSealed(record, opened.armor()).catch(() => {});
}

export const bareAddress = (value: string) =>
	(value.match(/<([^<>]+)>/)?.[1] ?? value).trim().toLowerCase();

async function lookupPublicKeys(emails: string[]) {
	const res = await apiFetch(
		`/api/inbox/v1/pgp/public-keys?emails=${encodeURIComponent(emails.join(","))}`,
	);
	if (!res.ok) throw new Error("Could not look up recipient keys");
	const data = (await res.json()) as {
		keys: Array<{ email: string; publicKey: string; external: boolean }>;
	};
	return new Map(data.keys.map((k) => [k.email.toLowerCase(), k]));
}

export async function listContactKeys() {
	const res = await apiFetch("/api/inbox/v1/pgp/contacts");
	if (!res.ok) throw new Error("Could not load contact keys");
	const data = (await res.json()) as {
		contacts: Array<{ email: string; fingerprint: string }>;
	};
	return data.contacts;
}

export async function saveContactKey(email: string, publicKey: string) {
	senderKeys.clear();
	const res = await apiFetch("/api/inbox/v1/pgp/contacts", {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email, publicKey }),
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => ({}))) as { why?: string };
		throw new Error(body.why || "Could not save the key");
	}
}

export async function deleteContactKey(email: string) {
	senderKeys.clear();
	const res = await apiFetch(
		`/api/inbox/v1/pgp/contacts?email=${encodeURIComponent(email)}`,
		{ method: "DELETE" },
	);
	if (!res.ok) throw new Error("Could not delete the key");
}

export type ProtectionChoice =
	| { type: "password"; password: string }
	| { type: "plain" }
	| { type: "cancel" };

type ProtectionPrompt = (missing: string[]) => Promise<ProtectionChoice>;
let prompt: ProtectionPrompt | null = null;
export const setProtectionPrompt = (next: ProtectionPrompt | null) => {
	prompt = next;
};

export class SendCancelled extends Error {
	constructor() {
		super("Send cancelled");
	}
}

/**
 * Turn an outgoing body into what may leave the browser. Mailboxes without a
 * key, or with the lock button off, pass through unchanged.
 */
export async function sealOutgoing(input: {
	mailboxId: string;
	recipients: string[];
	text: string;
	html?: string;
	hasAttachments?: boolean;
}): Promise<{ text: string; html?: string }> {
	const { mailboxId, text, html } = input;
	const own = await fetchMailboxKey(mailboxId);
	if (!own.enabled || !getEncryptOnSend(mailboxId)) return { text, html };

	const signingKey = unlocked.get(mailboxId);
	if (!signingKey) throw new Error("Unlock this mailbox before sending");
	if (input.hasAttachments) {
		throw new Error(
			"Attachments cannot be encrypted. Remove them or switch the lock off",
		);
	}

	const recipients = [...new Set(input.recipients.map(bareAddress))];
	const keys = await lookupPublicKeys(recipients);
	const missing = recipients.filter((r) => !keys.has(r));
	const content: MailContent = { text, html };

	if (missing.length === 0) {
		const found = [...keys.values()];
		// Other mail clients show our HTML wrapper as source, so outside this
		// server only the plain text goes out, as Proton does for inline PGP.
		const external = found.some((k) => k.external);
		return {
			text: await encryptContent(
				external ? { text } : content,
				[...new Set([...found.map((k) => k.publicKey), own.publicKey])],
				signingKey,
			),
		};
	}

	const choice = (await prompt?.(missing)) ?? { type: "cancel" };
	if (choice.type === "plain") return { text, html };
	if (choice.type === "cancel") throw new SendCancelled();
	return {
		text: await encryptWithPassword(content, choice.password, {
			ownPublicKeys: [own.publicKey],
			signingKey,
			comment: `Password-protected message. Open ${window.location.origin}/dashboard/decrypt`,
		}),
	};
}

/** Drafts are encrypted to the mailbox itself before they are autosaved. */
export async function sealDraft(
	mailboxId: string,
	draft: { text?: string; html?: string },
): Promise<{ text?: string; html?: string }> {
	if (!draft.text && !draft.html) return draft;
	const own = await fetchMailboxKey(mailboxId);
	if (!own.enabled) return draft;
	return {
		text: await encryptContent(
			{ text: draft.text ?? "", html: draft.html || undefined },
			[own.publicKey],
		),
		html: "",
	};
}

export async function openDraft<
	T extends { mailboxId: string; text: string; html: string },
>(draft: T): Promise<T> {
	const key = unlocked.get(draft.mailboxId);
	if (!key || !isPgpMessage(draft.text)) return draft;
	try {
		const { text, html } = await decryptContent(draft.text, key);
		return { ...draft, text, html: html ?? "" };
	} catch {
		// Sealed to a key this mailbox no longer has: leave it as stored.
		return draft;
	}
}

type ThreadMessageLike = {
	fromEmail?: string;
	email?: {
		fromEmail?: string;
		textBody?: string | null;
		htmlBody?: string | null;
	} | null;
};

export type Encryption = "verified" | "unsigned" | "unverified" | "failed";

type Opened = Awaited<ReturnType<typeof decryptContent>>;

const REMEMBER_KEYS_MS = 10 * 60_000;
const senderKeys = new Map<string, { publicKey?: string; until: number }>();

/** Senders' keys, asking the server only about those not seen lately. */
async function lookupSenders(emails: string[]) {
	const now = Date.now();
	const unknown = emails.filter((e) => (senderKeys.get(e)?.until ?? 0) < now);
	if (unknown.length) {
		const found = await lookupPublicKeys(unknown);
		for (const email of unknown) {
			senderKeys.set(email, {
				publicKey: found.get(email)?.publicKey,
				until: now + REMEMBER_KEYS_MS,
			});
		}
	}
	return new Map(emails.map((e) => [e, senderKeys.get(e)?.publicKey]));
}

const MAX_OPENED = 200;
const openedBodies = new Map<string, Promise<Opened>>();

/** Each message is decrypted once per page load; memory only. */
function openBody(
	mailboxId: string,
	body: string,
	key: PrivateKey,
	publicKey: string | undefined,
) {
	const id = [mailboxId, publicKey ?? "", body].join("\n");
	const known = openedBodies.get(id);
	if (known) return known;
	const opening = decryptContent(body, key, publicKey ? [publicKey] : []);
	openedBodies.set(id, opening);
	opening.catch(() => openedBodies.delete(id));
	const [oldest] = openedBodies.keys();
	if (openedBodies.size > MAX_OPENED && oldest) openedBodies.delete(oldest);
	return opening;
}

/** Replace encrypted bodies with their plaintext, in memory only. */
export async function openMessages<T extends ThreadMessageLike>(
	mailboxId: string,
	messages: T[],
): Promise<Array<T & { encryption?: Encryption }>> {
	const key = unlocked.get(mailboxId);
	const sender = (m: T) => bareAddress(m.email?.fromEmail || m.fromEmail || "");
	const sealed = messages.filter((m) => isPgpMessage(m.email?.textBody));
	const senders = sealed.length
		? await lookupSenders([...new Set(sealed.map(sender))]).catch(() => null)
		: null;

	return Promise.all(
		messages.map(async (message) => {
			const body = message.email?.textBody;
			if (!message.email || !isPgpMessage(body)) return message;
			try {
				if (!key) throw new Error("locked");
				const out = await openBody(
					mailboxId,
					body as string,
					key,
					senders?.get(sender(message)),
				);
				return {
					...message,
					encryption: out.signature,
					email: {
						...message.email,
						textBody: out.text,
						htmlBody: out.html ?? null,
					},
				};
			} catch {
				return {
					...message,
					encryption: "failed" as const,
					email: {
						...message.email,
						textBody: "This message is encrypted and this key cannot open it.",
						htmlBody: null,
					},
				};
			}
		}),
	);
}
