import { db } from "@reloop/db/client";
import { mailbox, mailboxPgpKey, pgpContactKey } from "@reloop/db/schema";
import { inspectKeyPair, inspectPublicKey } from "@reloop/pgp";
import { and, eq, inArray } from "drizzle-orm";
import { createError } from "evlog";

async function assertMailbox(mailboxId: string, organizationId: string) {
	const mbx = await db.query.mailbox.findFirst({
		where: and(
			eq(mailbox.id, mailboxId),
			eq(mailbox.organizationId, organizationId),
		),
		columns: { id: true },
	});
	if (!mbx) {
		throw createError({
			status: 404,
			message: "Mailbox not found",
			why: `Mailbox ${mailboxId} was not found in your organization`,
			fix: "Verify the mailbox ID",
		});
	}
}

export async function getMailboxKeyController(
	mailboxId: string,
	organizationId: string,
) {
	await assertMailbox(mailboxId, organizationId);
	const key = await db.query.mailboxPgpKey.findFirst({
		where: eq(mailboxPgpKey.mailboxId, mailboxId),
	});
	return key
		? {
				enabled: true as const,
				publicKey: key.publicKey,
				encryptedPrivateKey: key.encryptedPrivateKey,
				fingerprint: key.fingerprint,
			}
		: { enabled: false as const };
}

export async function createMailboxKeyController(
	mailboxId: string,
	organizationId: string,
	body: { publicKey: string; encryptedPrivateKey: string },
) {
	await assertMailbox(mailboxId, organizationId);

	let fingerprint: string;
	try {
		({ fingerprint } = await inspectKeyPair(
			body.publicKey,
			body.encryptedPrivateKey,
		));
	} catch (error) {
		throw createError({
			status: 400,
			message: "Invalid key pair",
			why: error instanceof Error ? error.message : String(error),
			fix: "Upload an armored public key and its passphrase-protected private key",
		});
	}

	// Never overwrite: older mail is only readable with the original key.
	const [created] = await db
		.insert(mailboxPgpKey)
		.values({ mailboxId, fingerprint, ...body })
		.onConflictDoNothing()
		.returning({ fingerprint: mailboxPgpKey.fingerprint });
	if (!created) {
		throw createError({
			status: 409,
			message: "This mailbox already has a key",
			why: "Replacing it would make the stored mail unreadable",
			fix: "Unlock the existing key with its passphrase",
		});
	}
	return { fingerprint: created.fingerprint };
}

export async function lookupPublicKeysController(
	organizationId: string,
	emails: string[],
) {
	const addresses = emails.map((e) => e.trim().toLowerCase()).filter(Boolean);
	if (addresses.length === 0) return { keys: [] };
	const own = await db
		.select({ email: mailbox.email, publicKey: mailboxPgpKey.publicKey })
		.from(mailboxPgpKey)
		.innerJoin(mailbox, eq(mailbox.id, mailboxPgpKey.mailboxId))
		.where(
			and(
				eq(mailbox.organizationId, organizationId),
				inArray(mailbox.email, addresses),
			),
		);
	const contacts = await db
		.select({
			email: pgpContactKey.email,
			publicKey: pgpContactKey.publicKey,
		})
		.from(pgpContactKey)
		.where(
			and(
				eq(pgpContactKey.organizationId, organizationId),
				inArray(pgpContactKey.email, addresses),
			),
		);
	// A mailbox hosted here always wins over an imported key for its address.
	const hosted = new Set(own.map((k) => k.email.toLowerCase()));
	return {
		keys: [
			...own.map((k) => ({ ...k, external: false })),
			...contacts
				.filter((k) => !hosted.has(k.email))
				.map((k) => ({ ...k, external: true })),
		],
	};
}

export async function listContactKeysController(organizationId: string) {
	const contacts = await db
		.select({
			email: pgpContactKey.email,
			fingerprint: pgpContactKey.fingerprint,
		})
		.from(pgpContactKey)
		.where(eq(pgpContactKey.organizationId, organizationId));
	return { contacts };
}

export async function saveContactKeyController(
	organizationId: string,
	body: { email: string; publicKey: string },
) {
	let key: Awaited<ReturnType<typeof inspectPublicKey>>;
	try {
		key = await inspectPublicKey(body.publicKey);
	} catch (error) {
		throw createError({
			status: 400,
			message: "Invalid public key",
			why: error instanceof Error ? error.message : String(error),
			fix: "Paste the contact's armored PGP public key",
		});
	}
	const email = body.email.trim().toLowerCase();
	await db
		.insert(pgpContactKey)
		.values({ organizationId, email, ...key })
		.onConflictDoUpdate({
			target: [pgpContactKey.organizationId, pgpContactKey.email],
			set: key,
		});
	return { email, fingerprint: key.fingerprint };
}

export async function deleteContactKeyController(
	organizationId: string,
	email: string,
) {
	await db
		.delete(pgpContactKey)
		.where(
			and(
				eq(pgpContactKey.organizationId, organizationId),
				eq(pgpContactKey.email, email.trim().toLowerCase()),
			),
		);
	return { success: true };
}
