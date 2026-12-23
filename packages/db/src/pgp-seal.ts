import { encryptContent, isPgpMessage, type MailContent } from "@reloop/pgp";
import { eq } from "drizzle-orm";
import { db } from "./client";
import { mailbox, mailboxPgpKey } from "./schema";

/** Public key of the mailbox that owns `email`, if it has encryption on. */
export async function findMailboxPublicKey(
	email: string,
): Promise<string | null> {
	const address = (email.match(/<([^<>]+)>/)?.[1] ?? email)
		.trim()
		.toLowerCase();
	const [row] = await db
		.select({ publicKey: mailboxPgpKey.publicKey })
		.from(mailboxPgpKey)
		.innerJoin(mailbox, eq(mailbox.id, mailboxPgpKey.mailboxId))
		.where(eq(mailbox.email, address))
		.limit(1);
	return row?.publicKey ?? null;
}

/**
 * Encrypt a message body for storage. A body that already is an OpenPGP
 * message (encrypted by the sender) is kept as it is.
 */
export async function sealBody(
	publicKey: string,
	content: { text?: string | null; html?: string | null },
): Promise<{ text: string; html: null }> {
	const text = content.text ?? "";
	if (!content.html && isPgpMessage(text)) return { text, html: null };
	const plain: MailContent = { text, html: content.html || undefined };
	return { text: await encryptContent(plain, [publicKey]), html: null };
}

/** Encrypt a full MIME message (headers, bodies and attachments). */
export function sealRaw(publicKey: string, raw: string): Promise<string> {
	return encryptContent({ text: raw }, [publicKey]);
}
