/**
 * Mailboxes, including end-to-end encrypted ones.
 *
 * This process never sees a password. To read, it makes a throwaway key pair;
 * a person opens a temporary link, enters their password in the browser, and
 * the browser returns the mailbox key sealed to that pair. To send encrypted,
 * the draft goes to such a link and the browser encrypts and sends it.
 */
import { createHash } from "node:crypto";
import * as openpgp from "openpgp";
import type { ReloopClient } from "./client";
import { mailboxEndpoints } from "./endpoints";

const KEY_LIFETIME_MS = 60 * 60 * 1000;
const PGP_PREFIX = "-----BEGIN PGP MESSAGE-----";
const HTML_PREFIX = "Content-Type: text/html; charset=utf-8\n\n";

export type Mailbox = {
	id: string;
	email: string;
	displayName: string | null;
};

export type MailboxMessage = {
	id: string;
	mailboxId: string;
	fromEmail: string;
	toEmails: string[];
	subject: string | null;
	textBody: string | null;
	createdAt: string;
};

type Link = {
	status: "pending" | "done";
	sealedKey?: string;
	mailboxKey: { publicKey: string; fingerprint: string } | null;
};

export type CreatedLink = { url: string; expiresAt: string };

// Held in memory only, per API key, and gone when the process stops.
const pending = new Map<
	string,
	{ id: string; privateKey: openpgp.PrivateKey }
>();
const unlocked = new Map<string, { key: openpgp.PrivateKey; until: number }>();

export const isEncrypted = (body: string | null | undefined): body is string =>
	body?.trimStart().startsWith(PGP_PREFIX) ?? false;

export class MailboxApi {
	readonly #client: ReloopClient;
	readonly #owner: string;

	constructor(client: ReloopClient, apiKey: string) {
		this.#client = client;
		this.#owner = createHash("sha256").update(apiKey).digest("hex");
	}

	list(): Promise<Mailbox[]> {
		return this.#client.request<Mailbox[]>({
			method: "GET",
			path: mailboxEndpoints.list,
			idempotent: true,
		});
	}

	messages(mailboxId: string, limit: number): Promise<MailboxMessage[]> {
		return this.#client.request<MailboxMessage[]>({
			method: "GET",
			path: mailboxEndpoints.messages,
			query: { mailboxId, limit },
			idempotent: true,
		});
	}

	message(id: string): Promise<MailboxMessage> {
		return this.#client.request<MailboxMessage>({
			method: "GET",
			path: mailboxEndpoints.message(id),
			idempotent: true,
		});
	}

	send(input: {
		mailboxId: string;
		to: string[];
		subject: string;
		text: string;
	}): Promise<{ id?: string; messageId?: string }> {
		return this.#client.request({
			method: "POST",
			path: mailboxEndpoints.send,
			body: input,
			idempotent: false,
		});
	}

	#createLink(body: Record<string, unknown>) {
		return this.#client.request<CreatedLink & { id: string }>({
			method: "POST",
			path: mailboxEndpoints.links,
			body,
			idempotent: false,
		});
	}

	async requestUnlock(mailboxId: string): Promise<CreatedLink> {
		const pair = await openpgp.generateKey({
			type: "ecc",
			curve: "curve25519Legacy",
			userIDs: [{ name: "reloop-mcp" }],
			format: "object",
		});
		const { id, url, expiresAt } = await this.#createLink({
			mailboxId,
			kind: "unlock",
			publicKey: pair.publicKey.armor(),
		});
		pending.set(this.#slot(mailboxId), { id, privateKey: pair.privateKey });
		return { url, expiresAt };
	}

	/** The link key stays in the URL fragment, so the server cannot read the draft. */
	async requestEncryptedSend(
		mailboxId: string,
		draft: { to: string[]; subject: string; text: string },
	): Promise<CreatedLink> {
		const raw = crypto.getRandomValues(new Uint8Array(32));
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
			"encrypt",
		]);
		const sealed = await crypto.subtle.encrypt(
			{ name: "AES-GCM", iv },
			key,
			new TextEncoder().encode(JSON.stringify(draft)),
		);
		const payload = Buffer.concat([iv, Buffer.from(sealed)]);
		const { url, expiresAt } = await this.#createLink({
			mailboxId,
			kind: "send",
			payload: payload.toString("base64url"),
		});
		return {
			url: `${url}#${Buffer.from(raw).toString("base64url")}`,
			expiresAt,
		};
	}

	lock(mailboxId: string): void {
		pending.delete(this.#slot(mailboxId));
		unlocked.delete(this.#slot(mailboxId));
	}

	/** Plaintext, or null while nobody has unlocked this mailbox. */
	async decrypt(mailboxId: string, armored: string): Promise<string | null> {
		const key = await this.#key(mailboxId);
		if (!key) return null;
		const { data } = await openpgp.decrypt({
			message: await openpgp.readMessage({ armoredMessage: armored.trim() }),
			decryptionKeys: key,
		});
		const text = String(data).replace(/\r\n/g, "\n");
		return text.startsWith(HTML_PREFIX) ? text.slice(HTML_PREFIX.length) : text;
	}

	#slot(mailboxId: string): string {
		return `${this.#owner}:${mailboxId}`;
	}

	async #key(mailboxId: string): Promise<openpgp.PrivateKey | null> {
		const slot = this.#slot(mailboxId);
		const held = unlocked.get(slot);
		if (held && held.until > Date.now()) return held.key;
		unlocked.delete(slot);

		const waiting = pending.get(slot);
		if (!waiting) return null;
		const link = await this.#client
			.request<Link>({
				method: "GET",
				path: mailboxEndpoints.link(waiting.id),
				idempotent: true,
			})
			.catch(() => null);
		if (!link) {
			pending.delete(slot);
			return null;
		}
		if (!link.sealedKey) return null;

		const { data } = await openpgp.decrypt({
			message: await openpgp.readMessage({ armoredMessage: link.sealedKey }),
			decryptionKeys: waiting.privateKey,
		});
		const key = await openpgp.readPrivateKey({ armoredKey: String(data) });
		if (key.getFingerprint() !== link.mailboxKey?.fingerprint) return null;
		pending.delete(slot);
		unlocked.set(slot, { key, until: Date.now() + KEY_LIFETIME_MS });
		return key;
	}
}
